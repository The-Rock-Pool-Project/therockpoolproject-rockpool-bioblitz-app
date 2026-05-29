import { onCall, HttpsError, CallableRequest } from "firebase-functions/v2/https";
import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";

interface ParticipantEntry {
  email?: string;
  childrenCount?: number;
  joinedAt?: admin.firestore.Timestamp;
}

interface AttendeeRow {
  uid: string;
  displayName: string;
  teamCode: string | null;
  teamName: string | null;
  childrenCount: number;
  joinedAt: string | null;
}

interface AttendeesSummary {
  totalAttendees: number;
  totalChildren: number;
  teamCount: number;
}

interface AttendeesResult {
  attendees: AttendeeRow[];
  summary: AttendeesSummary;
}

/**
 * Resolve a Firestore Timestamp-like value to ISO. Tolerates plain strings,
 * Date objects, and Admin SDK Timestamps.
 *
 * @param {unknown} value possibly a Timestamp, Date, or ISO string
 * @return {string | null} ISO string or null when unparseable
 */
function toIso(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof (value as admin.firestore.Timestamp).toDate === "function") {
    return (value as admin.firestore.Timestamp).toDate().toISOString();
  }
  return null;
}

/**
 * HTTPS callable returning a sanitised attendee list for a single event.
 * Strips PII (email, postcode, hub, inat id) server-side; only fields safe
 * for in-event display are returned. The caller must be an authenticated
 * participant of the event (their uid present in events/{slug}.participants
 * or their email in events/{slug}.members).
 */
export const getEventAttendees = onCall(
  { region: "europe-west2" },
  async (request: CallableRequest<{ eventSlug?: string }>): Promise<AttendeesResult> => {
    if (!request.auth) {
      throw new HttpsError("failed-precondition", "Authentication required");
    }
    const slug = request.data?.eventSlug;
    if (!slug || typeof slug !== "string") {
      throw new HttpsError("invalid-argument", "eventSlug is required");
    }

    const db = admin.firestore();
    const eventSnap = await db.doc(`events/${slug}`).get();
    if (!eventSnap.exists) {
      throw new HttpsError("not-found", `Event ${slug} not found`);
    }
    const eventData = eventSnap.data() ?? {};
    const participants: Record<string, ParticipantEntry> = eventData.participants ?? {};
    const memberEmails: string[] = Array.isArray(eventData.members) ? eventData.members : [];

    const callerUid = request.auth.uid;
    const callerEmail = request.auth.token.email;
    const isParticipant =
      !!participants[callerUid] ||
      (typeof callerEmail === "string" && memberEmails.includes(callerEmail));
    if (!isParticipant) {
      logger.warn(`getEventAttendees: ${callerUid} is not a participant of ${slug}`);
      throw new HttpsError("permission-denied", "Only event participants may view attendees");
    }

    const uids = Object.keys(participants);
    if (uids.length === 0) {
      return { attendees: [], summary: { totalAttendees: 0, totalChildren: 0, teamCount: 0 } };
    }

    const memberRefs = uids.map((uid) => db.doc(`members/${uid}`));
    const [memberSnaps, teamsSnap] = await Promise.all([
      db.getAll(...memberRefs),
      db.collection("teams").where("eventId", "==", slug).get(),
    ]);

    const memberByUid = new Map<string, FirebaseFirestore.DocumentData>();
    for (const snap of memberSnaps) {
      if (snap.exists) memberByUid.set(snap.id, snap.data() ?? {});
    }

    const teamByUid = new Map<string, { code: string; teamName: string }>();
    const teamsWithParticipants = new Set<string>();
    // Doc id is `${eventId}_${code}` so the bare 4-digit code surfaces to
    // clients (callers compare against `users/{uid}.teams[eventId]` which
    // stores the bare code).
    const teamPrefix = `${slug}_`;
    for (const teamDoc of teamsSnap.docs) {
      const data = teamDoc.data();
      const teamMembers: string[] = Array.isArray(data.members) ? data.members : [];
      const bareCode = teamDoc.id.startsWith(teamPrefix) ? teamDoc.id.slice(teamPrefix.length) : teamDoc.id;
      for (const uid of teamMembers) {
        if (participants[uid]) {
          teamByUid.set(uid, { code: bareCode, teamName: data.teamName ?? "Unknown team" });
          teamsWithParticipants.add(teamDoc.id);
        }
      }
    }

    const attendees: AttendeeRow[] = uids.map((uid) => {
      const m = memberByUid.get(uid) ?? {};
      const first = (m.firstName ?? "").toString().trim();
      const last = (m.lastName ?? "").toString().trim();
      const displayName = (first + " " + last).trim() || "Unknown";
      const team = teamByUid.get(uid) ?? null;
      const p = participants[uid] ?? {};
      return {
        uid,
        displayName,
        teamCode: team?.code ?? null,
        teamName: team?.teamName ?? null,
        childrenCount: typeof p.childrenCount === "number" ? p.childrenCount : 0,
        joinedAt: toIso(p.joinedAt),
      };
    });

    attendees.sort((a, b) => a.displayName.localeCompare(b.displayName));

    const totalChildren = attendees.reduce((sum, a) => sum + a.childrenCount, 0);
    return {
      attendees,
      summary: {
        totalAttendees: attendees.length,
        totalChildren,
        teamCount: teamsWithParticipants.size,
      },
    };
  },
);
