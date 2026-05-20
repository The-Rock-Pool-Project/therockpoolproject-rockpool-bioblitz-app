import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as admin from "firebase-admin";
import { v4 as uuidv4 } from "uuid";
import { FieldValue } from "firebase-admin/firestore";

export const deleteAccount = onCall(
  { region: "europe-west2" },
  async (request) => {
    const auth = request.auth;
    if (!auth) {
      throw new HttpsError("unauthenticated", "Must be authenticated");
    }
    const uid = auth.uid;
    const db = admin.firestore();

    const anonId = uuidv4();

    const userDataSnap = await db.doc(`userData/${uid}`).get();
    const userData = userDataSnap.data() || {};
    const inatUserId = userData.inat_user_id as number | undefined;
    const userEmail = userData.email as string | undefined;

    const batch = db.batch();

    // 2) Clone & anonymize their profile under anonId, then delete originals
    const cleanUserData = { ...userData };
    if ("email" in cleanUserData) cleanUserData.email = null;
    if ("inat_user_id" in cleanUserData) cleanUserData.inat_user_id = null;
    batch.set(db.doc(`userData/${anonId}`), cleanUserData);
    batch.delete(db.doc(`userData/${uid}`));

    const userSnap = await db.doc(`users/${uid}`).get();
    if (userSnap.exists) {
      const user = userSnap.data() as Record<string, unknown>;
      batch.set(db.doc(`users/${anonId}`), { ...user });
      batch.delete(db.doc(`users/${uid}`));
    }

    // 3) Teams cleanup: remove old UID & iNat, then union anonId back in
    const teamsSnap = await db
      .collection("teams")
      .where("members", "array-contains", uid)
      .get();
    teamsSnap.forEach((snapshot) => {
      const data = snapshot.data() as { creator?: string };
      const ref = snapshot.ref;

      batch.update(ref, {
        members: FieldValue.arrayRemove(uid),
        inatUsers: inatUserId != null ?
          FieldValue.arrayRemove(inatUserId) :
          undefined,
      });

      // 3b) if they were the creator, make anonId the new creator
      if (data.creator === uid) {
        batch.update(ref, { creator: anonId });
      }

      // 3c) add the anonymized references
      batch.update(ref, {
        members: FieldValue.arrayUnion(anonId),
        inatUsers: FieldValue.arrayUnion(anonId),
      });
    });

    // 4) Observations cleanup: reassign all obs.userId → anonId
    const obsSnap = await db
      .collection("observations")
      .where("userId", "==", uid)
      .get();
    obsSnap.forEach((snapshot) => {
      batch.update(snapshot.ref, { userId: anonId });
    });

    // 5) UserStats cleanup: reassign userId → anonId
    const statsSnap = await db
      .collection("userStats")
      .where("userId", "==", uid)
      .get();
    statsSnap.forEach((snapshot) => {
      batch.update(snapshot.ref, { userId: anonId });
    });

    // 6) Events cleanup by email and iNat ID (no UID removal)
    if (userEmail) {
      const evByEmail = await db
        .collection("events")
        .where("members", "array-contains", userEmail)
        .get();
      evByEmail.forEach((snapshot) => {
        const ref = snapshot.ref;
        // remove their email
        batch.update(ref, {
          members: FieldValue.arrayRemove(userEmail),
        });
        // add anon placeholder
        batch.update(ref, {
          members: FieldValue.arrayUnion(`anon:${anonId}`),
        });
      });
    }
    if (typeof inatUserId === "number") {
      const evByInat = await db
        .collection("events")
        .where("inatIds", "array-contains", inatUserId)
        .get();
      evByInat.forEach((snapshot) => {
        const ref = snapshot.ref;
        // remove numeric iNat id
        batch.update(ref, {
          inatIds: FieldValue.arrayRemove(inatUserId),
        });
        // add anonId string
        batch.update(ref, {
          inatIds: FieldValue.arrayUnion(anonId),
        });
      });
    }

    // 6b) RPP membership doc: clone to anonId with anonymised name/email
    // (per Story 2.1 AC #8 — postcode/hub/createdAt/tncsAcceptedAt/inatUserId
    // retained for hub-level reporting) and delete the original. The original
    // must be removed so a future sign-in with the same iNat username (which
    // produces the same Firebase UID) re-enters the registration flow.
    const memberSnap = await db.doc(`members/${uid}`).get();
    if (memberSnap.exists) {
      const member = memberSnap.data() ?? {};
      batch.set(db.doc(`members/${anonId}`), {
        ...member,
        firstName: "[deleted]",
        lastName: "[deleted]",
        email: "[deleted]",
      });
      batch.delete(memberSnap.ref);
    }

    // 7) Commit batch
    await batch.commit();

    // 8) Finally delete the Auth user
    await admin.auth().deleteUser(uid);

    return { success: true };
  }
);
