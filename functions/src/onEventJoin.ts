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
    const eventHub = payload.eventHub ?? "";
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

      // Build the PDF-aligned subscriber field set. hub_* only populated
      // when the event has a hub linkage in [rockpool] meta.
      const fields: Record<string, string> = {
        event_id: eventInatProjectId,
        event_name: eventName,
        event_location: eventLocation,
        event_start: eventStart,
        event_finish: eventFinish,
        event_description: eventDescription,
        event_slug: eventSlug,
      };
      if (eventHub) {
        Object.assign(fields, await hubFields(db, eventHub));
      }

      // Choose the confirmation group. National BioBlitz events use a
      // single dedicated group (no rotation); everything else cycles
      // across the 5-lane rotation to bypass MailerLite's 24h automation
      // cooldown when several events run on the same day.
      let groupId: string | undefined;
      let rotationLabel = "national";
      if (isNational) {
        groupId = cfg.nationalGroupId;
        if (!groupId) {
          logger.warn("onEventJoin: National event but nationalGroupId not configured; skipping group assignment");
        }
      } else {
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
        `Synced event join for ${uid} to MailerLite (subscriber ${subscriber.id}, hub ${eventHub || "n/a"}, group ${groupId}, ${rotationLabel}, event ${eventSlug})`,
      );
      return { ok: true };
    } catch (err) {
      logger.error(`onEventJoin error for ${uid} (event ${eventSlug})`, err);
      return { ok: true };
    }
  },
);
