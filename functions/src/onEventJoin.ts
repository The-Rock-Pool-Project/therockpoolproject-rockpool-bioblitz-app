import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {
  assignToGroup,
  findSubscriber,
  loadMailerliteConfig,
  mailerliteApiKey,
  sleep,
  unassignFromGroup,
  upsertSubscriber,
} from "./services/mailerlite";

const MIN_ROTATION_SIZE = 5;
const POST_UNASSIGN_DELAY_MS = 1000;

interface JoinPayload {
  eventSlug?: string;
  eventInatProjectId?: string;
  eventName?: string;
  eventLocation?: string;
  eventStart?: string;
  eventFinish?: string;
  eventDescription?: string;
  eventHub?: string;
  // iNat place id for the project. Used to resolve a hub via
  // `hubs/{id}.inatPlaceId` when there is no explicit `eventHub` override.
  // No match → pilot/testing event route (per the Shiny-app logic).
  eventPlaceId?: number;
}

const EMPTY_DESCRIPTION_FALLBACK = "For more information contact the hub admin";

interface MemberDoc {
  email?: string;
  hub?: string;
  firstName?: string;
  lastName?: string;
}

interface HubDoc {
  name?: string;
  url?: string;
  email?: string;
}

/**
 * Atomically increments the join rotation counter and returns the next
 * index (mod size). Creates the counter doc on first call.
 *
 * @param {FirebaseFirestore.Firestore} db - Firestore instance.
 * @param {number} size - Rotation size; modulo applied to the counter.
 * @return {Promise<number>} Rotation index in the range [0, size).
 */
async function nextJoinRotationIndex(
  db: FirebaseFirestore.Firestore,
  size: number,
): Promise<number> {
  const ref = db.collection("config").doc("mailerlite")
    .collection("rotations").doc("join");

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const current = (snap.data()?.index as number | undefined) ?? -1;
    const next = current + 1;
    tx.set(ref, { index: next }, { merge: true });
    return ((next % size) + size) % size;
  });
}

/**
 * Find the hub doc id whose `inatPlaceId` matches the supplied iNat place id.
 * Mirrors the Shiny app's hub-lookup table. Returns undefined when no hub
 * matches, which is the pilot/testing event signal.
 *
 * @param {FirebaseFirestore.Firestore} db - Firestore instance.
 * @param {number} placeId - iNat project place id.
 * @return {Promise<string | undefined>} Matching hub doc id, if any.
 */
/**
 * Coerce a hand-entered place id to a number.
 *
 * Defined here rather than imported from hubStats, which did not exist when
 * this function was written and is not deployed everywhere this one is.
 * Same rules as that copy: empty and non-positive values are no id at all.
 *
 * @param {unknown} value the raw stored or incoming value
 * @return {number | undefined} the place id, or undefined if there isn't one
 */
export function toPlaceId(value: unknown): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

/**
 * Match a place id against a list of hubs, coercing both sides.
 *
 * Pure so the coercion can be tested without Firestore, which is where the
 * bug lived: a typed `where("inatPlaceId", "==", 222420)` query silently
 * matches nothing when the stored value is the STRING "222420", and Firestore
 * gives no error for that. Every event with a place then fell through to the
 * pilot group.
 *
 * @param {Array} hubs hub id and its raw stored place id
 * @param {number} placeId the event's place id
 * @return {string | undefined} the matching hub id, if exactly one matches
 */
export function matchHubByPlaceId(
  hubs: Array<{ id: string; inatPlaceId: unknown }>,
  placeId: number,
): string | undefined {
  const wanted = toPlaceId(placeId);
  if (wanted === undefined) return undefined;
  const hit = hubs.find((h) => toPlaceId(h.inatPlaceId) === wanted);
  return hit?.id;
}

/**
 * Resolve a hub from an event's iNaturalist place id.
 *
 * Reads the whole `hubs` collection rather than querying by field. It is a
 * handful of documents, and the values are hand-entered in the console, so
 * they arrive as numbers or strings depending on who typed them. Coercing in
 * code is the only thing that survives that; `hubStats` and `hubInatCounts`
 * already do exactly this, and this function being the odd one out is what
 * sent every normal event to the pilot list.
 *
 * @param {FirebaseFirestore.Firestore} db Firestore instance
 * @param {number} placeId the event's place id
 * @return {Promise<string | undefined>} the hub id, or undefined
 */
async function findHubByPlaceId(
  db: FirebaseFirestore.Firestore,
  placeId: number,
): Promise<string | undefined> {
  try {
    const snap = await db.collection("hubs").get();
    return matchHubByPlaceId(
      snap.docs.map((d) => ({ id: d.id, inatPlaceId: d.data().inatPlaceId })),
      placeId,
    );
  } catch (err) {
    logger.warn(`findHubByPlaceId(${placeId}) failed`, err);
    return undefined;
  }
}

/**
 * Load a hub doc and return the merge fields to forward to MailerLite.
 * Returns an empty object if the hub doc is missing or unreadable.
 *
 * @param {FirebaseFirestore.Firestore} db - Firestore instance.
 * @param {string} hubId - Hub document id.
 * @return {Promise<Record<string, string>>} Hub-derived custom fields.
 */
async function hubFields(
  db: FirebaseFirestore.Firestore,
  hubId: string,
): Promise<Record<string, string>> {
  try {
    const snap = await db.collection("hubs").doc(hubId).get();
    if (!snap.exists) {
      logger.warn(`Hub doc ${hubId} not found`);
      return {};
    }
    const data = (snap.data() as HubDoc) ?? {};
    const out: Record<string, string> = {};
    if (data.name) out.hub_name = data.name;
    if (data.url) out.hub_url = data.url;
    if (data.email) out.hub_email = data.email;
    return out;
  } catch (err) {
    logger.warn(`Failed to read hub ${hubId}`, err);
    return {};
  }
}

/**
 * HTTPS callable that fires a MailerLite event-join confirmation for the
 * calling user. The client should invoke this fire-and-forget after
 * `EventService.addToEvent` resolves. A single set of five MailerLite
 * automations (rotated to bypass the 24h cooldown) handles every hub —
 * hub-specific copy is rendered via subscriber custom fields (`hub_name`,
 * `hub_url`, `hub_meeting_point`, `hub_email`) consumed by template merge
 * tags. All MailerLite errors are caught and logged; the callable always
 * resolves with `{ ok: true }` so the join UX is never blocked.
 */
export const onEventJoin = onCall(
  {
    region: "europe-west2",
    secrets: [mailerliteApiKey],
  },
  async (request): Promise<{ ok: true }> => {
    if (!request.auth) {
      throw new HttpsError("failed-precondition", "Authentication required");
    }

    const uid = request.auth.uid;
    const payload = (request.data ?? {}) as JoinPayload;
    const eventSlug = payload.eventSlug ?? "";
    const eventInatProjectId = payload.eventInatProjectId ?? "";
    const eventName = payload.eventName ?? "";
    const eventLocation = payload.eventLocation ?? "";
    const eventStart = payload.eventStart ?? "";
    const eventFinish = payload.eventFinish ?? "";
    const eventPlaceId = typeof payload.eventPlaceId === "number" ? payload.eventPlaceId : undefined;
    const eventDescription = payload.eventDescription && payload.eventDescription.trim().length > 0 ?
      payload.eventDescription :
      EMPTY_DESCRIPTION_FALLBACK;

    try {
      const db = admin.firestore();

      const memberSnap = await db.collection("members").doc(uid).get();
      if (!memberSnap.exists) {
        logger.warn(`onEventJoin: member doc missing for ${uid}; skipping`);
        return { ok: true };
      }
      const member = memberSnap.data() as MemberDoc;
      const { email, firstName, lastName } = member;
      if (!email) {
        logger.warn(`onEventJoin: member ${uid} missing email; skipping`);
        return { ok: true };
      }

      const cfg = await loadMailerliteConfig(db);
      const isNational = eventName.toLowerCase().includes("national");

      // Resolve the effective hub id. Admin override wins (set via
      // `hub: cornwall` in the iNat project's [rockpool] meta block). Fall
      // back to a place-id lookup against hubs/{id}.inatPlaceId, mirroring
      // the Shiny app's reference list. Undefined → pilot/testing route.
      let resolvedHub = payload.eventHub ?? "";
      // Coerced, not type-checked. The stored hub place ids are hand-entered
      // strings, and there is no reason to assume the incoming one is
      // cleaner than they are.
      const placeId = toPlaceId(eventPlaceId);
      if (!resolvedHub && !isNational && placeId !== undefined) {
        resolvedHub = await findHubByPlaceId(db, placeId) ?? "";
      }

      // Build the PDF-aligned subscriber field set. hub_* only populated
      // when the event resolves to a known hub; for pilot events (and
      // National, where the email template ignores hub fields) we
      // explicitly blank them so stale values from prior sign-ups don't
      // leak through the merge tags in the confirmation email.
      const fields: Record<string, string> = {
        event_id: eventInatProjectId,
        event_name: eventName,
        event_location: eventLocation,
        event_start: eventStart,
        event_finish: eventFinish,
        event_description: eventDescription,
        event_slug: eventSlug,
      };
      if (resolvedHub) {
        Object.assign(fields, await hubFields(db, resolvedHub));
      } else {
        fields.hub_name = "";
        fields.hub_url = "";
        fields.hub_email = "";
      }

      // Choose the confirmation group.
      //   National (title contains "national") → nationalGroupId
      //   Resolved hub                          → 5-lane rotation
      //   Neither                               → pilotGroupId
      // The 5-lane rotation exists to bypass MailerLite's 24h automation
      // cooldown when one user signs up to several events the same day.
      let groupId: string | undefined;
      let rotationLabel: string;
      if (isNational) {
        groupId = cfg.nationalGroupId;
        rotationLabel = "national";
        if (!groupId) {
          logger.warn("onEventJoin: National event but nationalGroupId not configured; skipping group assignment");
        }
      } else if (resolvedHub) {
        const groupIds = cfg.joinGroupIds ?? [];
        if (groupIds.length < MIN_ROTATION_SIZE) {
          logger.warn(
            `onEventJoin: config/mailerlite.joinGroupIds has ${groupIds.length} entries; need at least ${MIN_ROTATION_SIZE}. Skipping.`,
          );
          return { ok: true };
        }
        const index = await nextJoinRotationIndex(db, groupIds.length);
        groupId = groupIds[index];
        rotationLabel = `lane-${index}`;
      } else {
        groupId = cfg.pilotGroupId;
        rotationLabel = "pilot";
        if (!groupId) {
          logger.warn("onEventJoin: pilot event but pilotGroupId not configured; skipping group assignment");
        }
      }

      let subscriber = await findSubscriber(email);
      if (!subscriber) {
        const upserted = await upsertSubscriber(email, fields, firstName, lastName);
        if (!upserted) {
          logger.error(`onEventJoin: failed to upsert subscriber for ${email}`);
          return { ok: true };
        }
        subscriber = { id: upserted.id, fields };
      } else {
        const refreshed = await upsertSubscriber(email, fields, firstName, lastName);
        if (refreshed) subscriber = { id: refreshed.id, fields };
      }

      if (!groupId) {
        // Missing config — subscriber fields are still updated above so the
        // data lands in MailerLite even if no automation fires.
        return { ok: true };
      }

      await unassignFromGroup(subscriber.id, groupId);
      await sleep(POST_UNASSIGN_DELAY_MS);
      const assigned = await assignToGroup(subscriber.id, groupId);
      if (!assigned) {
        logger.error(
          `onEventJoin: assign failed for ${email} (group ${groupId})`,
        );
        return { ok: true };
      }

      logger.info(
        `Synced event join for ${uid} to MailerLite (subscriber ${subscriber.id}, hub ${resolvedHub || "n/a"}, group ${groupId}, ${rotationLabel}, event ${eventSlug})`,
      );
      return { ok: true };
    } catch (err) {
      logger.error(`onEventJoin error for ${uid} (event ${eventSlug})`, err);
      return { ok: true };
    }
  },
);
