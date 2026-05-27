import { onDocumentUpdated } from "firebase-functions/v2/firestore";
import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";

/**
 * Cleanup trigger: when the last member leaves a team, delete the team doc
 * and any teamStats docs associated with it. Client-side delete is blocked
 * by firestore.rules (only the creator may delete), so this runs server-side
 * to keep orphaned empty teams out of the system.
 */
export const onTeamMembersChanged = onDocumentUpdated(
  {
    document: "teams/{teamCode}",
    region: "europe-west2",
  },
  async (event) => {
    const afterRef = event.data?.after.ref;
    const after = event.data?.after.data();
    if (!afterRef || !after) return;

    const members = Array.isArray(after.members) ? after.members : [];
    if (members.length > 0) return;

    const teamCode = event.params.teamCode;
    const db = admin.firestore();

    logger.info(`onTeamMembersChanged: team ${teamCode} is empty; cleaning up`);

    const batch = db.batch();
    batch.delete(afterRef);

    const statsSnap = await db
      .collection("teamStats")
      .where("teamId", "==", teamCode)
      .get();
    statsSnap.forEach((doc) => batch.delete(doc.ref));

    try {
      await batch.commit();
      logger.info(`onTeamMembersChanged: deleted team ${teamCode} + ${statsSnap.size} teamStats`);
    } catch (err) {
      logger.error(`onTeamMembersChanged: cleanup failed for ${teamCode}`, err);
    }
  },
);
