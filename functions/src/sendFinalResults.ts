import { onSchedule } from "firebase-functions/v2/scheduler";
import * as admin from "firebase-admin";

interface EventData {
  name?: string;
  members?: string[];
  date?: string;
  [key: string]: any;
}

interface UserStats {
  userId: string;
  observationCount: number;
  potentialScore: number;
  actualScore: number;
}

interface TeamStats {
  teamId: string;
  actualScore: number;
}

interface TeamData {
  teamName: string;
  [key: string]: any;
}

interface EventContext {
  userStats: Map<string, UserStats>;
  teamStats: Map<string, TeamStats>;
  teams: Map<string, TeamData>;
}

/**
 * Scheduled function to send final Bioblitz results via email.
 * Runs daily at 1 AM UTC to process events that concluded 4 days ago.
 *
 * @returns {Promise<void>} A promise that resolves after all events are processed.
 */
export const sendFinalResults = onSchedule(
  {
    schedule: "0 1 * * *",
    timeZone: "UTC",
    region: "europe-west2",
    memory: "1GiB",
    timeoutSeconds: 540,
  },
  async (): Promise<void> => {
    const db = admin.firestore();

    try {
      const now = new Date();
      const targetDate = new Date(now);
      targetDate.setUTCDate(now.getUTCDate() - 4);
      targetDate.setUTCHours(0, 0, 0, 0);

      const nextDay = new Date(targetDate);
      nextDay.setUTCDate(targetDate.getUTCDate() + 1);

      const startIso = targetDate.toISOString();
      const endIso = nextDay.toISOString();

      console.log(`Searching for events between ${startIso} and ${endIso}`);

      const evSnap = await db
        .collection("events")
        .where("date", ">=", startIso)
        .where("date", "<", endIso)
        .get();

      if (evSnap.empty) {
        console.log("No events found in the date range.");
        return;
      }

      for (const evDoc of evSnap.docs) {
        await processEvent(db, evDoc);
      }

      console.log("Finished processing all events.");
    } catch (error) {
      console.error("sendFinalResults error:", error);
      throw error;
    }
  }
);

/**
 * Processes a single event to compute winners and send summary email.
 *
 * @param {FirebaseFirestore.Firestore} db - Firestore instance.
 * @param {FirebaseFirestore.DocumentSnapshot} evDoc - Document snapshot of the event.
 * @return {Promise<void>} A promise that resolves once the event is processed.
 */
async function processEvent(
  db: FirebaseFirestore.Firestore,
  evDoc: FirebaseFirestore.DocumentSnapshot
): Promise<void> {
  const eventId = evDoc.id;
  const evData = evDoc.data() as EventData;
  const eventName = evData?.name || eventId;

  try {
    // Load all event-related data upfront
    const eventContext = await loadEventContext(db, eventId);

    const [topTeam, topUser] = getTopPerformers(eventContext);
    const csv = await buildAttendeeCSV(db, eventId, evData.members || [], eventContext);
    const [teamEmails, userEmail] = await getWinnerEmails(db, eventId, topTeam?.teamId, topUser?.userId);
    const html = generateReportHTML(eventName, topTeam, topUser, teamEmails, userEmail, eventContext);
    await sendReport(db, eventId, eventName, html, csv);
  } catch (error) {
    console.error(`Error processing event ${eventId}:`, error);
  }
}

/**
 * Loads all event-related data upfront to minimize database requests.
 *
 * @param {FirebaseFirestore.Firestore} db - Firestore instance.
 * @param {string} eventId - The event identifier.
 * @return {Promise<EventContext>} Event context with all necessary data.
 */
async function loadEventContext(
  db: FirebaseFirestore.Firestore,
  eventId: string
): Promise<EventContext> {
  const [userStatsSnap, teamStatsSnap, teamsSnap] = await Promise.all([
    db.collection("userStats").where("eventId", "==", eventId).get(),
    db.collection("teamStats").where("eventId", "==", eventId).get(),
    db.collection("teams").where("eventId", "==", eventId).get(),
  ]);

  const userStats = new Map<string, UserStats>();
  userStatsSnap.forEach((doc) => {
    const data = doc.data() as UserStats;
    userStats.set(data.userId, data);
  });

  const teamStats = new Map<string, TeamStats>();
  teamStatsSnap.forEach((doc) => {
    const data = doc.data() as TeamStats;
    teamStats.set(data.teamId, data);
  });

  const teams = new Map<string, TeamData>();
  teamsSnap.forEach((doc) => {
    const data = doc.data() as TeamData;
    teams.set(doc.id, data);
  });

  return { userStats, teamStats, teams };
}

/**
 * Gets the top scoring team and user for the given event.
 *
 * @return {Promise<string>} CSV-formatted string.
 * @param {EventContext} eventContext - Pre-loaded event data.
 */
function getTopPerformers(
  eventContext: EventContext
): [TeamStats | null, UserStats | null] {
  let topTeam: TeamStats | null = null;
  let topUser: UserStats | null = null;

  // Find top team
  for (const teamStat of eventContext.teamStats.values()) {
    if (teamStat.actualScore > 0 && (!topTeam || teamStat.actualScore > topTeam.actualScore)) {
      topTeam = teamStat;
    }
  }

  // Find top user
  for (const userStat of eventContext.userStats.values()) {
    if (userStat.actualScore > 0 && (!topUser || userStat.actualScore > topUser.actualScore)) {
      topUser = userStat;
    }
  }

  return [topTeam, topUser];
}

/**
 * Builds a CSV string of event members and their statistics.
 *
 * @param {FirebaseFirestore.Firestore} db - Firestore instance.
 * @param {string} eventId - Event identifier.
 * @param {string[]} memberEmails - List of member emails.
 * @param {EventContext} eventContext - Pre-loaded event data.
 * @return {Promise<string>} CSV-formatted string.
 */
async function buildAttendeeCSV(
  db: FirebaseFirestore.Firestore,
  eventId: string,
  memberEmails: string[],
  eventContext: EventContext
): Promise<string> {
  const header = [
    "userId",
    "email",
    "inatUserId",
    "teamId",
    "teamName",
    "observationCount",
    "potentialScore",
    "actualScore",
  ];
  const rows = [header.join(",")];

  const BATCH_SIZE = 10;
  for (let i = 0; i < memberEmails.length; i += BATCH_SIZE) {
    const batch = memberEmails.slice(i, i + BATCH_SIZE);
    const batchRows = await Promise.all(
      batch.map((email) => buildAttendeeRow(db, eventId, email, eventContext))
    );
    rows.push(...batchRows);
  }

  return rows.join("\n");
}

/**
 * Builds a single row of CSV for one attendee.
 *
 * @param {FirebaseFirestore.Firestore} db - Firestore instance.
 * @param {string} eventId - Event identifier.
 * @param {string} email - User email.
 * @param {EventContext} eventContext - Pre-loaded event data.
 * @return {Promise<string>} CSV row.
 */
async function buildAttendeeRow(
  db: FirebaseFirestore.Firestore,
  eventId: string,
  email: string,
  eventContext: EventContext
): Promise<string> {
  try {
    const udQuery = await db.collection("userData").where("email", "==", email).limit(1).get();

    let uid = "";
    let inatId: number | string = "";
    if (!udQuery.empty) {
      const udSnap = udQuery.docs[0];
      uid = udSnap.id;
      inatId = udSnap.data().inat_user_id ?? "";
    }

    let obsCount: number | string = "";
    let potential: number | string = "";
    let actualScore: number | string = "";
    if (uid && eventContext.userStats.has(uid)) {
      const stats = eventContext.userStats.get(uid)!;
      obsCount = stats.observationCount ?? 0;
      potential = stats.potentialScore ?? 0;
      actualScore = stats.actualScore ?? 0;
    }

    let teamId = "";
    let teamName = "";
    if (uid) {
      const userSnap = await db.collection("users").doc(uid).get();
      const teams = userSnap.data()?.teams as Record<string, string> || {};
      teamId = teams[eventId] || "";
      if (teamId && eventContext.teams.has(teamId)) {
        teamName = eventContext.teams.get(teamId)!.teamName || "";
      }
    }

    return [uid, email, inatId, teamId, teamName, obsCount, potential, actualScore].join(",");
  } catch (err) {
    console.error(`Error building row for ${email}:`, err);
    return ["", email, "", "", "", "", "", ""].join(",");
  }
}

/**
 * Retrieves emails for winning team and user.
 *
 * @param {FirebaseFirestore.Firestore} db - Firestore instance.
 * @param {string} eventId - Event identifier.
 * @param {string | undefined} topTeamId - Top team ID.
 * @param {string | undefined} topUserId - Top user ID.
 * @return {Promise<[string[], string]>} Array of team emails, and user email.
 */
async function getWinnerEmails(
  db: FirebaseFirestore.Firestore,
  eventId: string,
  topTeamId?: string,
  topUserId?: string
): Promise<[string[], string]> {
  const [teamEmails, userEmail] = await Promise.all([
    getTeamEmails(db, eventId, topTeamId),
    getUserEmail(db, topUserId),
  ]);
  return [teamEmails, userEmail];
}

/**
 * Retrieves emails of users in a given team.
 *
 * @param {FirebaseFirestore.Firestore} db - Firestore instance.
 * @param {string} eventId - Event identifier.
 * @param {string | undefined} teamId - Team ID.
 * @return {Promise<string[]>} List of email addresses.
 */
async function getTeamEmails(
  db: FirebaseFirestore.Firestore,
  eventId: string,
  teamId?: string
): Promise<string[]> {
  if (!teamId) return [];

  const snap = await db.collection("users").where(`teams.${eventId}`, "==", teamId).get();
  const emails = await Promise.all(
    snap.docs.map(async (doc) => {
      const userData = await db.collection("userData").doc(doc.id).get();
      return userData.data()?.email || "";
    })
  );

  return emails.filter(Boolean);
}

/**
 * Gets email address for a single user.
 *
 * @param {FirebaseFirestore.Firestore} db - Firestore instance.
 * @param {string | undefined} userId - User ID.
 * @return {Promise<string>} Email address or empty string.
 */
async function getUserEmail(
  db: FirebaseFirestore.Firestore,
  userId?: string
): Promise<string> {
  if (!userId) return "";
  const doc = await db.collection("userData").doc(userId).get();
  return doc.data()?.email || "";
}

/**
 * Generates the HTML email body for the final results.
 *
 * @param {string} eventName - Event name.
 * @param {TeamStats | null} topTeam - Top team data.
 * @param {UserStats | null} topUser - Top user data.
 * @param {string[]} teamEmails - Emails of top team members.
 * @param {string} userEmail - Email of top user.
 * @param {EventContext} eventContext - Pre-loaded event data.
 * @return {string} HTML content.
 */
function generateReportHTML(
  eventName: string,
  topTeam: TeamStats | null,
  topUser: UserStats | null,
  teamEmails: string[],
  userEmail: string,
  eventContext: EventContext
): string {
  const teamDisplay = topTeam ? (() => {
    const teamName = eventContext.teams.get(topTeam.teamId)?.teamName || topTeam.teamId;
    return `${teamName} (Score: ${topTeam.actualScore})${teamEmails.length ? ` - ${teamEmails.join(", ")}` : ""}`;
  })() : "No team winner";

  const userDisplay = topUser ?
    `${topUser.userId} (Score: ${topUser.actualScore})${userEmail ? ` - ${userEmail}` : ""}` :
    "No individual winner";

  return `
    <h2>Bioblitz Results: ${eventName}</h2>
    <p>The Bioblitz <strong>${eventName}</strong> concluded four days ago.</p>
    <p><strong>Winning Team:</strong> ${teamDisplay}</p>
    <p><strong>Winning Individual:</strong> ${userDisplay}</p>
    <p><em>See attached CSV for detailed attendee results.</em></p>
  `.trim();
}

/**
 * Queues an email with final report and CSV attachment.
 *
 * @param {FirebaseFirestore.Firestore} db - Firestore instance.
 * @param {string} eventId - Event identifier.
 * @param {string} eventName - Event name.
 * @param {string} html - Email HTML content.
 * @param {string} csv - CSV string content.
 * @return {Promise<void>} A promise that resolves when email is queued.
 */
async function sendReport(
  db: FirebaseFirestore.Firestore,
  eventId: string,
  eventName: string,
  html: string,
  csv: string
): Promise<void> {
  const reportEmail = process.env.REPORT_EMAIL?.split(", ");
  if (!reportEmail) {
    console.error("REPORT_EMAIL environment variable not set.");
    return;
  }

  await db.collection("mail").add({
    to: reportEmail,
    message: {
      subject: `Final Bioblitz Results: ${eventName}`,
      html,
      attachments: [
        {
          filename: `${eventId}-attendees.csv`,
          content: csv,
          type: "text/csv",
          disposition: "attachment",
        },
      ],
    },
  });
}
