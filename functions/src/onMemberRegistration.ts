import { onDocumentCreated } from "firebase-functions/v2/firestore";
import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {
  assignToGroup,
  loadMailerliteConfig,
  mailerliteApiKey,
  upsertSubscriber,
} from "./services/mailerlite";

interface MemberDoc {
  firstName?: string;
  lastName?: string;
  email?: string;
  postcode?: string;
  hub?: string;
}

/**
 * Resolve a hub doc id to its display name. Falls back to the raw id and
 * logs a warning when the hub doc is missing or unreadable.
 *
 * @param {FirebaseFirestore.Firestore} db - Firestore instance.
 * @param {string} hubId - Hub document id (e.g. "cornwall").
 * @return {Promise<string>} Hub display name, or the id as a fallback.
 */
async function resolveHubName(db: FirebaseFirestore.Firestore, hubId: string): Promise<string> {
  try {
    const snap = await db.collection("hubs").doc(hubId).get();
    const name = snap.data()?.name;
    if (typeof name === "string" && name.length > 0) return name;
    logger.warn(`Hub doc ${hubId} missing name field; falling back to id`);
    return hubId;
  } catch (err) {
    logger.warn(`Failed to read hub ${hubId}; falling back to id`, err);
    return hubId;
  }
}

/**
 * Firestore trigger that syncs newly created members to MailerLite. Upserts
 * the subscriber with custom fields, then assigns them to the Members group
 * to trigger the welcome automation. Fire-and-forget: errors are logged but
 * never re-thrown so the primary Firestore write is unaffected.
 */
export const onMemberRegistration = onDocumentCreated(
  {
    document: "members/{uid}",
    region: "europe-west2",
    secrets: [mailerliteApiKey],
  },
  async (event) => {
    const snap = event.data;
    if (!snap) {
      logger.warn("onMemberRegistration fired without a snapshot");
      return;
    }

    const data = snap.data() as MemberDoc;
    const { email, firstName, lastName, postcode, hub } = data;

    if (!email) {
      logger.error(`Member ${snap.id} created without email; skipping MailerLite sync`);
      return;
    }

    try {
      const db = admin.firestore();
      const cfg = await loadMailerliteConfig(db);
      const membersGroupId = cfg.membersGroupId;
      if (!membersGroupId) {
        logger.warn(
          `config/mailerlite.membersGroupId is not set; skipping group assign for member ${snap.id}`,
        );
        // Still upsert the subscriber so their details land in MailerLite —
        // just can't fire the welcome automation without a group id.
      }

      const homeHub = hub ? await resolveHubName(db, hub) : "";

      const fields: Record<string, string> = {
        home_hub: homeHub,
        z_i_p: postcode ?? "",
      };

      const subscriber = await upsertSubscriber(email, fields, firstName, lastName);
      if (!subscriber) {
        logger.error(`MailerLite upsert returned null for member ${snap.id} (${email})`);
        return;
      }

      if (!membersGroupId) return;

      const assigned = await assignToGroup(subscriber.id, membersGroupId);
      if (!assigned) {
        logger.error(`MailerLite group assign failed for member ${snap.id} (${email})`);
        return;
      }

      logger.info(`Synced member ${snap.id} to MailerLite (subscriber ${subscriber.id})`);
    } catch (err) {
      logger.error(`onMemberRegistration error for ${snap.id}`, err);
    }
  },
);
