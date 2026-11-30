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

// The rotation exists only to dodge MailerLite's 24h per-automation cooldown
// when one subscriber attends two events ending on the same day. It is an
// optimisation, not a correctness requirement, so it is NOT a precondition for
// running. Requiring five group ids here is what stopped every follow-up email
// between the new app's launch and 2026-10-22: the client's workspace has one
// follow-up group (176396691452200328), five were never created, and the guard
// returned on every daily run while logging only a warning.
const IDEAL_ROTATION_SIZE = 5;
const PARTICIPANT_DELAY_MS = 1000;

// Window ends this many days back. Zero, plus the 1-day default lookback,
// puts this on events dated YESTERDAY: a participant hears from us the
// morning after the event instead of five days later (client request,
// 2026-11-16, superseding the 5-day timing in planning/story 2.2.md).
//
// `events/{slug}.date` is the event START and is the only time on the doc, so
// "the morning after" is as close to the finish as we can get without
// deriving an end from iNaturalist. Depending on the hour an event ran, the
// email lands 9 to 33 hours later.
//
// Note this deliberately inverts the old ordering: `sendFinalResults` still
// emails the ADMIN their CSV at 4 days, so participants now hear first.
const FOLLOW_UP_OFFSET_DAYS = 0;
const DEFAULT_LOOKBACK_DAYS = 1;

// Each participant costs ~2s of sleep, so a 540s run clears roughly 250 of
// them. Capping events per run keeps a backlog draining across consecutive
// days instead of timing out mid-event every time.
const MAX_EVENTS_PER_RUN = 10;

interface MailerLiteConfig {
  followUpGroupIds?: string[];
  followUpLookbackDays?: number;
}

interface EventDoc {
  date?: string;
  members?: string[];
  followUpEmailSent?: boolean;
  followUpAutomationIndex?: number;
}

/**
 * Tally of what actually happened to an event's participants. Exists because
 * every function in services/mailerlite.ts returns null/false on failure
 * rather than throwing, so without counting there is no way to tell a
 * successful run from one where the API key was missing and nothing sent.
 */
export interface FollowUpOutcome {
  attempted: number;
  succeeded: number;
  missingSubscriber: number;
  failed: number;
}

/**
 * Compute the [start, end) ISO date window for events awaiting follow-up.
 *
 * `lookbackDays` of 1 yields exactly one UTC day, ending FOLLOW_UP_OFFSET_DAYS
 * back — with the offset at 0, that day is yesterday. A larger value widens
 * the window backwards so a run that was skipped or failed is picked up again
 * later, rather than being lost forever.
 *
 * @param {Date} now - Current time.
 * @param {number} lookbackDays - How many days the window spans; min 1.
 * @return {{startIso: string, endIso: string}} ISO range strings.
 */
export function followUpWindow(
  now: Date,
  lookbackDays: number = DEFAULT_LOOKBACK_DAYS,
): { startIso: string; endIso: string } {
  const days = Number.isFinite(lookbackDays) && lookbackDays >= 1 ?
    Math.floor(lookbackDays) :
    DEFAULT_LOOKBACK_DAYS;

  const end = new Date(now);
  end.setUTCDate(now.getUTCDate() - FOLLOW_UP_OFFSET_DAYS);
  end.setUTCHours(0, 0, 0, 0);

  const start = new Date(end);
  start.setUTCDate(end.getUTCDate() - days);

  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

/**
 * Pick the rotation slot for the nth event of a run. Degrades cleanly to a
 * single group, which is the pre-app Shiny behaviour.
 *
 * @param {string[]} groupIds - Configured MailerLite group ids.
 * @param {number} counter - Zero-based event counter for this run.
 * @return {{groupId: string, index: number} | null} Slot, or null if unconfigured.
 */
export function selectRotationGroup(
  groupIds: string[],
  counter: number,
): { groupId: string; index: number } | null {
  if (groupIds.length === 0) return null;
  const index = ((counter % groupIds.length) + groupIds.length) % groupIds.length;
  return { groupId: groupIds[index], index };
}

/**
 * Whether an event may be marked `followUpEmailSent`.
 *
 * The marker is permanent and the window moves on, so writing it after a run
 * that sent nothing silently destroys the event's only chance of a follow-up.
 * A partial success still marks: re-running would re-email everyone who did
 * receive it.
 *
 * @param {FollowUpOutcome} outcome - Tally from runEventFollowUp.
 * @return {boolean} True when the event is done with.
 */
export function shouldMarkSent(outcome: FollowUpOutcome): boolean {
  if (outcome.attempted === 0) return true;
  return outcome.succeeded > 0;
}

/**
 * Run a single event's follow-up rotation. Cycles every participant through
 * unassign -> 1s wait -> reassign on the chosen rotation group, then marks the
 * event so it is skipped on subsequent runs, but only if at least one
 * participant was actually reassigned.
 *
 * @param {FirebaseFirestore.Firestore} db - Firestore instance.
 * @param {FirebaseFirestore.QueryDocumentSnapshot} evDoc - Event snapshot.
 * @param {string} groupId - MailerLite rotation group id for this event.
 * @param {number} index - Rotation index, modulo the group array length.
 * @return {Promise<FollowUpOutcome>} What happened, for the caller's logs.
 */
async function runEventFollowUp(
  db: FirebaseFirestore.Firestore,
  evDoc: FirebaseFirestore.QueryDocumentSnapshot,
  groupId: string,
  index: number,
): Promise<FollowUpOutcome> {
  const data = evDoc.data() as EventDoc;
  const emails = data.members ?? [];
  const outcome: FollowUpOutcome = {
    attempted: 0,
    succeeded: 0,
    missingSubscriber: 0,
    failed: 0,
  };

  logger.info(`Follow-up for event ${evDoc.id}: ${emails.length} participants, group ${groupId} (rotation index ${index})`);

  for (const email of emails) {
    outcome.attempted += 1;
    try {
      const subscriber = await findSubscriber(email);
      if (!subscriber) {
        outcome.missingSubscriber += 1;
        logger.warn(`No MailerLite subscriber for ${email} in event ${evDoc.id}; skipping`);
        continue;
      }
      // A false unassign is not fatal — the subscriber may simply not be in
      // the group yet. Only the re-assign fires the automation, so only its
      // result decides whether this participant counts as sent.
      await unassignFromGroup(subscriber.id, groupId);
      await sleep(PARTICIPANT_DELAY_MS);
      const assigned = await assignToGroup(subscriber.id, groupId);
      if (assigned) {
        outcome.succeeded += 1;
      } else {
        outcome.failed += 1;
        logger.error(`assignToGroup failed for ${email} in event ${evDoc.id} (group ${groupId})`);
      }
      await sleep(PARTICIPANT_DELAY_MS);
    } catch (err) {
      outcome.failed += 1;
      logger.error(`Follow-up error for ${email} in event ${evDoc.id}`, err);
    }
  }

  if (shouldMarkSent(outcome)) {
    await db.collection("events").doc(evDoc.id).set(
      { followUpEmailSent: true, followUpAutomationIndex: index },
      { merge: true },
    );
    logger.info(
      `Event ${evDoc.id} marked sent: ${outcome.succeeded}/${outcome.attempted} reassigned ` +
      `(${outcome.missingSubscriber} not in MailerLite, ${outcome.failed} failed)`,
    );
  } else {
    logger.error(
      `Event ${evDoc.id} NOT marked sent: 0 of ${outcome.attempted} participants reassigned. ` +
      "Leaving it eligible for a later run.",
    );
  }

  return outcome;
}

/**
 * Scheduled function that runs daily and triggers the post-event follow-up
 * email for events dated yesterday (FOLLOW_UP_OFFSET_DAYS + lookback days
 * ago, which with the offset at 0 is the previous UTC day). Uses a
 * rotation of the group ids in `config/mailerlite.followUpGroupIds` so the
 * same automation is not reused within MailerLite's 24h cooldown when
 * multiple events end on the same day. The rotation workaround is scheduled
 * for removal in Phase 2 once transactional email moves off MailerLite.
 */
export const triggerPostEventFollowUp = onSchedule(
  {
    schedule: "0 9 * * *",
    timeZone: "UTC",
    region: "europe-west2",
    memory: "512MiB",
    timeoutSeconds: 540,
    secrets: [mailerliteApiKey],
  },
  async (): Promise<void> => {
    const db = admin.firestore();

    const cfgSnap = await db.collection("config").doc("mailerlite").get();
    const cfg = (cfgSnap.data() as MailerLiteConfig | undefined) ?? {};
    const groupIds = cfg.followUpGroupIds ?? [];

    if (groupIds.length === 0) {
      logger.error(
        "config/mailerlite.followUpGroupIds is empty; no follow-up email can be sent. " +
        "Add at least one MailerLite group id.",
      );
      return;
    }
    if (groupIds.length < IDEAL_ROTATION_SIZE) {
      logger.warn(
        `config/mailerlite.followUpGroupIds has ${groupIds.length} entries; ${IDEAL_ROTATION_SIZE} are ` +
        "recommended so two events ending the same day cannot collide with MailerLite's 24h " +
        "automation cooldown. Running anyway.",
      );
    }

    const lookbackDays = cfg.followUpLookbackDays ?? DEFAULT_LOOKBACK_DAYS;
    const { startIso, endIso } = followUpWindow(new Date(), lookbackDays);
    logger.info(`Post-event follow-up window: ${startIso} → ${endIso} (lookback ${lookbackDays}d)`);

    const evSnap = await db
      .collection("events")
      .where("date", ">=", startIso)
      .where("date", "<", endIso)
      .orderBy("date")
      .get();

    if (evSnap.empty) {
      logger.info("No events found in follow-up window.");
      return;
    }

    const pending = evSnap.docs.filter(
      (d) => (d.data() as EventDoc).followUpEmailSent !== true,
    );
    if (pending.length === 0) {
      logger.info(`${evSnap.size} event(s) in window, all already followed up.`);
      return;
    }

    const batch = pending.slice(0, MAX_EVENTS_PER_RUN);
    if (pending.length > batch.length) {
      logger.warn(
        `${pending.length} events pending follow-up; processing the oldest ${batch.length} this run. ` +
        "The remainder follow on subsequent daily runs.",
      );
    }

    let rotationCounter = 0;
    for (const evDoc of batch) {
      const slot = selectRotationGroup(groupIds, rotationCounter);
      if (!slot) break;
      try {
        await runEventFollowUp(db, evDoc, slot.groupId, slot.index);
      } catch (err) {
        logger.error(`runEventFollowUp failed for ${evDoc.id}`, err);
      }
      rotationCounter += 1;
    }

    logger.info(`Post-event follow-up run complete (${batch.length} event(s) processed).`);
  },
);
