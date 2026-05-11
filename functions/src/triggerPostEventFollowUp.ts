import { onSchedule } from "firebase-functions/v2/scheduler";
import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {
  assignToGroup,
  findSubscriber,
  mailerliteApiKey,
  sleep,
  unassignFromGroup,
} from "./services/mailerlite";

const MIN_ROTATION_SIZE = 5;
const PARTICIPANT_DELAY_MS = 1000;

interface MailerLiteConfig {
  followUpGroupIds?: string[];
}

interface EventDoc {
  date?: string;
  members?: string[];
  followUpEmailSent?: boolean;
  followUpAutomationIndex?: number;
}

/**
 * Compute the [start, end) ISO date window for events that ended 4 days ago
 * (matches the day-after-final-results offset used by sendFinalResults).
 *
 * @param {Date} now - Current time.
 * @return {{startIso: string, endIso: string}} ISO range strings.
 */
function fourDaysAgoWindow(now: Date): { startIso: string; endIso: string } {
  const start = new Date(now);
  start.setUTCDate(now.getUTCDate() - 5);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 1);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

/**
 * Run a single event's follow-up rotation. Cycles every participant through
 * unassign → 1s wait → reassign on the chosen rotation group, then marks the
 * event so it is skipped on subsequent runs.
 *
 * @param {FirebaseFirestore.Firestore} db - Firestore instance.
 * @param {FirebaseFirestore.QueryDocumentSnapshot} evDoc - Event snapshot.
 * @param {string} groupId - MailerLite rotation group id for this event.

 * @param {number} index - Rotation index, modulo the group array length.
 */
async function runEventFollowUp(
  db: FirebaseFirestore.Firestore,
  evDoc: FirebaseFirestore.QueryDocumentSnapshot,
  groupId: string,
  index: number,
): Promise<void> {
  const data = evDoc.data() as EventDoc;
  const emails = data.members ?? [];
  logger.info(`Follow-up for event ${evDoc.id}: ${emails.length} participants, group ${groupId} (rotation index ${index})`);

  for (const email of emails) {
    try {
      const subscriber = await findSubscriber(email);
      if (!subscriber) {
        logger.warn(`No MailerLite subscriber for ${email} in event ${evDoc.id}; skipping`);
        continue;
      }
      await unassignFromGroup(subscriber.id, groupId);
      await sleep(PARTICIPANT_DELAY_MS);
      await assignToGroup(subscriber.id, groupId);
      await sleep(PARTICIPANT_DELAY_MS);
    } catch (err) {
      logger.error(`Follow-up error for ${email} in event ${evDoc.id}`, err);
    }
  }

  await db.collection("events").doc(evDoc.id).set(
    { followUpEmailSent: true, followUpAutomationIndex: index },
    { merge: true },
  );
}

/**
 * Scheduled function that runs daily and triggers the post-event follow-up
 * email for events that ended 4 days ago. Uses a five-automation rotation
 * (group ids in `config/mailerlite.followUpGroupIds`) so the same automation
 * is not reused within MailerLite's 24h cooldown when multiple events end on
 * the same day. The rotation workaround is scheduled for removal in Phase 2
 * once transactional email moves off MailerLite.
 */
export const triggerPostEventFollowUp = onSchedule(
  {
    schedule: "0 9 * * *",
    timeZone: "UTC",
    region: "europe-west2",
    memory: "512MiB",
    timeoutSeconds: 300,
    secrets: [mailerliteApiKey],
  },
  async (): Promise<void> => {
    const db = admin.firestore();

    const cfgSnap = await db.collection("config").doc("mailerlite").get();
    const cfg = (cfgSnap.data() as MailerLiteConfig | undefined) ?? {};
    const groupIds = cfg.followUpGroupIds ?? [];
    if (groupIds.length < MIN_ROTATION_SIZE) {
      logger.warn(
        `config/mailerlite.followUpGroupIds has ${groupIds.length} entries; need at least ${MIN_ROTATION_SIZE}. Skipping run.`,
      );
      return;
    }

    const { startIso, endIso } = fourDaysAgoWindow(new Date());
    logger.info(`Post-event follow-up window: ${startIso} → ${endIso}`);

    const evSnap = await db
      .collection("events")
      .where("date", ">=", startIso)
      .where("date", "<", endIso)
      .get();

    if (evSnap.empty) {
      logger.info("No events found in follow-up window.");
      return;
    }

    let rotationCounter = 0;
    for (const evDoc of evSnap.docs) {
      const data = evDoc.data() as EventDoc;
      if (data.followUpEmailSent === true) {
        logger.info(`Event ${evDoc.id} already followed up; skipping`);
        continue;
      }
      const index = rotationCounter % groupIds.length;
      const groupId = groupIds[index];
      try {
        await runEventFollowUp(db, evDoc, groupId, index);
      } catch (err) {
        logger.error(`runEventFollowUp failed for ${evDoc.id}`, err);
      }
      rotationCounter += 1;
    }

    logger.info("Post-event follow-up run complete.");
  },
);
