// functions/src/syncObservations.ts

import { onSchedule } from "firebase-functions/v2/scheduler";
import * as admin from "firebase-admin";
import * as ukScores from "./assets/uk_score.json";
import { WebflowClient } from "webflow-api";
import { Observation, Response } from "./models/inat";

// Constants
const EVENT_DURATION_MS = 90 * 60 * 1000;
const FOUR_DAYS_MS = 4 * 24 * 60 * 60 * 1000;
const INAT_PAGE_SIZE = 200;
const MAX_BATCH_SIZE = 500;

type Team = { teamId: string; members: string[]};
// Types
type UkScoreRow = { id: number; ukCount: number; [key: string]: unknown };

type WebflowEvent = {
  id: string;
  fieldData: {
    slug: string;
    name: string;
    projectId: string;
    ["project-id"]: string;
    ["exact-time-the-blitz-game-will-start"]: string;
    ["date---helps-us-only-shows-upcoming-events-we-cant-do-this-using-the-date-and-time-field"]: string;
    ["this-is-not-a-bioblitz"]: boolean;
    ["test-event"]: boolean;
  };
};


// Helper functions
/**
 * Retrieves the UK observation count for a given taxon ID.
 * @param {number} taxonId - The taxon identifier
 * @return {number} The UK observation count for the taxon
 */
function getUkCount(taxonId: number): number {
  const ukScoreArray = Array.isArray((ukScores as any).default) ?
    ((ukScores as any).default as UkScoreRow[]) :
    (ukScores as UkScoreRow[]);
  const found = ukScoreArray.find((row) => row.id === taxonId);
  return found?.ukCount ?? 0;
}

/**
 * Calculates the score based on observation count using predefined ranges.
 * @param {number} observationsCount - The number of observations
 * @return {number} The calculated score (1-10)
 */
function calculateScore(observationsCount: number): number {
  const scoreRanges = [
    { min: 1, max: 1, score: 10 },
    { min: 2, max: 2, score: 9 },
    { min: 3, max: 3, score: 8 },
    { min: 4, max: 4, score: 7 },
    { min: 5, max: 6, score: 6 },
    { min: 7, max: 12, score: 5 },
    { min: 13, max: 29, score: 4 },
    { min: 30, max: 84, score: 3 },
    { min: 85, max: 357, score: 2 },
    { min: 358, max: Infinity, score: 1 },
  ];
  const found = scoreRanges.find((r) => observationsCount >= r.min && observationsCount <= r.max);
  return found ? found.score : 1;
}

/**
 * Fetches recent bioblitz events from Webflow within the last 4 days.
 * @return {Promise<WebflowEvent[]>} Promise resolving to array of recent events
 */
async function fetchRecentWebflowEvents(): Promise<WebflowEvent[]> {
  const webflow = new WebflowClient({
    accessToken: process.env.WEBFLOW_ACCESS_TOKEN || "",
  });

  try {
    const resp = await webflow.collections.items.listItemsLive("6761e748382f7a483dc6c354");
    const items = resp.items as WebflowEvent[];

    const now = new Date();
    // base 4 days on 0 hours i.e. start of day
    const fourDaysAgo = new Date(new Date(new Date().setHours(0, 0, 0, 0)).getTime() - FOUR_DAYS_MS);
    return items.filter((event) => {
      const dateStr = event.fieldData["exact-time-the-blitz-game-will-start"];
      const date = new Date(dateStr);
      const includeTest = process.env.ENVIRONMENT != "prod" || event.fieldData["test-event"] == false;
      return (
        !event.fieldData["this-is-not-a-bioblitz"] &&
        date >= fourDaysAgo &&
        date <= now &&
        includeTest
      );
    });
  } catch (error) {
    console.error("[syncObservations] Error fetching Webflow events:", error);
    throw error;
  }
}

/**
 * Fetches ALL observations from iNaturalist API (no incremental sync).
 * Always fetches complete dataset to avoid timing issues with iNaturalist processing.
 * @param {string} projectId - The iNaturalist project identifier
 * @param {Date} startTime - Start time for observation filtering
 * @param {Date} endTime - End time for observation filtering
 * @param {string | null} updatedSince - Ignored (always null for full sync)
 * @return {Promise<Observation[]>} Promise resolving to array of observations
 */
async function fetchINatObservations(
  projectId: string,
  startTime: Date,
  endTime: Date
): Promise<Observation[]> {
  let allObservations: Observation[] = [];
  let page = 1;
  let hasMore = true;

  while (hasMore) {
    // Always fetch all observations - never use updated_since parameter
    const inatUrl = `https://api.inaturalist.org/v1/observations?project_id=${projectId}&d1=${startTime.toISOString()}&d2=${endTime.toISOString()}&per_page=${INAT_PAGE_SIZE}&page=${page}&order=asc&order_by=created_at`;

    // NOTE: Deliberately NOT adding updated_since parameter for reliability

    try {
      const res = await fetch(inatUrl, {
        method: "GET",
        headers: {
          "Cache-Control": "no-cache",
        },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      }

      const body = await res.json() as Response;

      if (!body.results || !Array.isArray(body.results)) {
        throw new Error("Unexpected response format");
      }

      allObservations = allObservations.concat(body.results);
      hasMore = body.results.length === INAT_PAGE_SIZE;
      page++;
    } catch (error) {
      console.error(`[syncObservations] Error fetching page ${page}:`, error);
      throw error;
    }
  }

  return allObservations;
}

/**
 * Retrieves existing observations from Firebase for a specific event.
 * @param {FirebaseFirestore.Firestore} db - Firestore database instance
 * @param {string} eventId - The event identifier
 * @return {Promise<Map<string, FirebaseFirestore.DocumentSnapshot>>} Promise resolving to map of observations
 */
async function getExistingObservationsForEvent(
  db: FirebaseFirestore.Firestore,
  eventId: string
): Promise<Map<string, FirebaseFirestore.DocumentSnapshot>> {
  const existingObs = await db.collection("observations")
    .where("eventId", "==", eventId)
    .get();

  const obsMap = new Map<string, FirebaseFirestore.DocumentSnapshot>();
  existingObs.forEach((doc) => obsMap.set(doc.id, doc));
  return obsMap;
}

/**
 * Fetches all users for a specific event to use as a reference.
 * @param {FirebaseFirestore.Firestore} db - Firestore database instance
 * @param {string} eventId - The event identifier
 * @return {Promise<Array<Team>>} Promise resolving to set of user IDs for the event
 */
async function getEventTeamsWithMembers(
  db: FirebaseFirestore.Firestore,
  eventId: string
): Promise<Array<Team>> {
  const teams: Array<Team> = [];

  // Get all users who have observations for this event
  const existingObsSnap = await db.collection("teams")
    .where("eventId", "==", eventId)
    .select("members")
    .get();

  existingObsSnap.forEach((doc) => {
    const members = doc.data().members;
    if (members.length) {
      const team: Team = {
        teamId: doc.id,
        members: doc.data().members,
      };
      teams.push(team);
    }
  });
  return teams;
}

/**
 * Processes observations for a single event, updating Firebase with new/changed data.
 * Uses existing updatedAt checking to minimize unnecessary Firebase writes.
 * @param {FirebaseFirestore.Firestore} db - Firestore database instance
 * @param {WebflowEvent} event - The event to process
 * @param {Observation[]} iNatObservations - Array of observations from iNaturalist
 * @param {string[]} currentINatIds - Array of all current observation IDs from iNaturalist
 * @return {Promise<void>} Promise that resolves when processing is complete
 */
async function processEventObservations(
  db: FirebaseFirestore.Firestore,
  event: WebflowEvent,
  iNatObservations: Observation[]
): Promise<void> {
  const slug = event.fieldData.slug;
  const eventTeams = await getEventTeamsWithMembers(db, slug);

  // Get all existing observations for this event for deletion checking
  const existingObsMap = await getExistingObservationsForEvent(db, slug);

  const obsIds = iNatObservations.map((obs) => String(obs.id));

  let batch = db.batch();
  let opCount = 0;

  // Process updated/new observations
  for (const obs of iNatObservations) {
    const id = String(obs.id);
    const userId = obs.user?.login ?? "unknown";
    const team: Team | undefined = eventTeams.find((team) => team.members.indexOf(userId) > -1);

    // Check if user exists in our event user reference
    if (!team) {
      console.log(`[syncObservations] Skipping obs ${id} — user ${userId} does not exist in event`);
      continue;
    }

    const existing = existingObsMap.get(id);
    const taxonId = obs.taxon?.id ?? null;
    const ukCount = taxonId ? getUkCount(taxonId) : 0;
    const score = calculateScore(ukCount);
    const actualScore: number | null = obs.quality_grade === "research" ? score : null;
    const photo = obs.taxon && obs.taxon.default_photo && obs.taxon.default_photo.license_code ? obs.taxon.default_photo.medium_url : null;

    const updates = {
      eventId: slug,
      userId,
      taxonId,
      name: obs.taxon?.preferred_common_name ?? obs.taxon?.name ?? "unknown",
      scientificName: obs.taxon?.name ?? null,
      imageUrl: obs.photos[0]?.url.replace("square", "medium") ?? null,
      taxonImg: photo,
      score,
      actualScore,
      timestamp: obs.created_at,
      updatedAt: obs.updated_at, // Store the iNat updated timestamp
      teamId: team.teamId,
    };

    if (!updates.name || updates.name === "unknown") {
      console.warn(`[syncObservations] Observation ${id} has no name, using fallback`);
    }

    const ref = db.collection("observations").doc(id);
    if (existing) {
      // Only update if the observation has actually changed
      const existingData = existing.data();
      const hasChanged = !existingData ||
        existingData.updatedAt !== obs.updated_at ||
        existingData.score !== score ||
        existingData.actualScore !== actualScore;

      if (hasChanged) {
        batch.update(ref, updates);
        opCount++;
        console.log(`[syncObservations] Updated observation ${id} (changed)`);
      } else {
        console.log(`[syncObservations] Skipped observation ${id} (no changes)`);
      }
    } else {
      batch.set(ref, updates);
      opCount++;
      console.log(`[syncObservations] Added new observation ${id}`);
    }

    // Commit batch if it's getting large
    if (opCount >= MAX_BATCH_SIZE) {
      await batch.commit();
      console.log(`[syncObservations] Committed batch of ${opCount} ops for event ${slug}`);
      batch = db.batch();
      opCount = 0;
    }
  }

  // Handle deletions for observations not found in current iNat IDs
  for (const [docId, doc] of existingObsMap) {
    if (obsIds.indexOf(docId) == -1) {
      console.log(`[syncObservations] Deleting obs ${docId} not found in current iNat observations`);
      batch.delete(doc.ref);
      opCount++;

      if (opCount >= MAX_BATCH_SIZE) {
        await batch.commit();
        console.log(`[syncObservations] Committed deletion batch of ${opCount} ops for event ${slug}`);
        batch = db.batch();
        opCount = 0;
      }
    }
  }

  // Commit final batch
  if (opCount > 0) {
    await batch.commit();
    console.log(`[syncObservations] Committed final batch of ${opCount} ops for event ${slug}`);
  }
}

/**
 * Recalculates and updates stats for a specific event after observation sync.
 * @param {FirebaseFirestore.Firestore} db - Firestore database instance
 * @param {string} eventId - The event identifier
 * @return {Promise<void>} Promise that resolves when stats are updated
 */
async function recalculateStatsForEvent(
  db: FirebaseFirestore.Firestore,
  eventId: string
): Promise<void> {
  console.log(`[syncObservations] Recalculating stats for event ${eventId}`);

  // Fetch all observations for this event
  const allObsSnap = await db
    .collection("observations")
    .where("eventId", "==", eventId)
    .get();

  // Get all teams for this event to ensure we track all users/teams even if they have no observations
  const eventTeams = await getEventTeamsWithMembers(db, eventId);
  const allUserIds = new Set<string>();
  const allTeamIds = new Set<string>();
  let opCount = 0;

  eventTeams.forEach((team) => {
    allTeamIds.add(team.teamId);
    team.members.forEach((member) => allUserIds.add(member));
  });

  // Initialize aggregation objects
  const userAgg: Record<string, { observationCount: number; potentialScore: number; actualScore: number }> = {};
  const teamAgg: Record<string, { observationCount: number; potentialScore: number; actualScore: number }> = {};
  const creatureAgg: Record<number, { commonName: string; latinName: string; imageUrl: string | null; count: number; score: number }> = {};

  // Initialize all users and teams with zero stats
  allUserIds.forEach((userId) => {
    userAgg[userId] = { observationCount: 0, potentialScore: 0, actualScore: 0 };
  });

  allTeamIds.forEach((teamId) => {
    teamAgg[teamId] = { observationCount: 0, potentialScore: 0, actualScore: 0 };
  });

  // Track which taxon IDs are present in current observations
  const currentTaxonIds = new Set<number>();

  // Aggregate data from all observations
  for (const doc of allObsSnap.docs) {
    const obs = doc.data();

    // Per-user aggregation
    userAgg[obs.userId] ??= { observationCount: 0, potentialScore: 0, actualScore: 0 };
    userAgg[obs.userId].observationCount++;
    userAgg[obs.userId].potentialScore += obs.score || 0;
    userAgg[obs.userId].actualScore += obs.actualScore || 0;

    // Per-team aggregation (if team exists)
    if (obs.teamId) {
      teamAgg[obs.teamId] ??= { observationCount: 0, potentialScore: 0, actualScore: 0 };
      teamAgg[obs.teamId].observationCount++;
      teamAgg[obs.teamId].potentialScore += obs.score || 0;
      teamAgg[obs.teamId].actualScore += obs.actualScore || 0;
    }

    // Per-creature aggregation
    const taxonId = obs.taxonId as number;
    if (taxonId) {
      currentTaxonIds.add(taxonId);
      creatureAgg[taxonId] ??= {
        commonName: obs.name,
        latinName: obs.scientificName,
        imageUrl: obs.taxonImg || null,
        count: 0,
        score: 0,
      };
      creatureAgg[taxonId].count++;
      creatureAgg[taxonId].score = obs.score || 0;
    }
  }

  // Update stats in batches
  const batch = db.batch();

  // Update user stats (including users with 0 observations)
  for (const [userId, stats] of Object.entries(userAgg)) {
    const userStatsQuery = await db
      .collection("userStats")
      .where("eventId", "==", eventId)
      .where("userId", "==", userId)
      .limit(1)
      .get();

    if (userStatsQuery.empty) {
      batch.set(db.collection("userStats").doc(), {
        userId,
        eventId,
        ...stats,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      opCount++;
    } else {
      const hasChanged =
      userStatsQuery.docs[0].data().potentialScore != stats.potentialScore ||
      userStatsQuery.docs[0].data().actualScore != stats.actualScore ||
      userStatsQuery.docs[0].data().observationCount != stats.observationCount;
      if (hasChanged) {
        batch.update(userStatsQuery.docs[0].ref, {
          ...stats,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        opCount++;
      }
    }
  }

  // Update team stats (including teams with 0 observations)
  for (const [teamId, stats] of Object.entries(teamAgg)) {
    const teamStatsQuery = await db
      .collection("teamStats")
      .where("eventId", "==", eventId)
      .where("teamId", "==", teamId)
      .limit(1)
      .get();

    if (teamStatsQuery.empty) {
      batch.set(db.collection("teamStats").doc(), {
        teamId,
        eventId,
        ...stats,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      opCount++;
    } else {
      const hasChanged =
      teamStatsQuery.docs[0].data().potentialScore != stats.potentialScore ||
      teamStatsQuery.docs[0].data().actualScore != stats.actualScore ||
      teamStatsQuery.docs[0].data().observationCount != stats.observationCount;
      if (hasChanged) {
        batch.update(teamStatsQuery.docs[0].ref, {
          ...stats,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        opCount++;
      }
    }
  }

  // Update taxonomy stats for current observations
  for (const [taxonIdStr, stats] of Object.entries(creatureAgg)) {
    const taxonId = Number(taxonIdStr);
    const taxonomyStatsQuery = await db
      .collection("taxonomyStats")
      .where("eventId", "==", eventId)
      .where("taxonId", "==", taxonId)
      .limit(1)
      .get();

    if (taxonomyStatsQuery.empty) {
      batch.set(db.collection("taxonomyStats").doc(), {
        eventId,
        taxonId,
        commonName: stats.commonName,
        latinName: stats.latinName,
        imageUrl: stats.imageUrl,
        count: stats.count,
        score: stats.score,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      opCount++;
    } else {
      const hasChanged = taxonomyStatsQuery.docs[0].data().count != stats.count;
      if (hasChanged) {
        batch.update(taxonomyStatsQuery.docs[0].ref, {
          count: stats.count,
          score: stats.score,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        opCount++;
      }
    }
  }

  // Delete taxonomy stats for taxa that are no longer present in observations
  const existingTaxonomyStatsQuery = await db
    .collection("taxonomyStats")
    .where("eventId", "==", eventId)
    .get();

  for (const doc of existingTaxonomyStatsQuery.docs) {
    const taxonId = doc.data().taxonId as number;
    if (!currentTaxonIds.has(taxonId)) {
      console.log(`[syncObservations] Deleting taxonomy stats for taxon ${taxonId} no longer in observations`);
      batch.delete(doc.ref);
    }
  }
  console.log(`[syncObservations] Commiting ${opCount} batched changes to the stats update`);
  await batch.commit();

  console.log(`[syncObservations] Stats recalculated for event ${eventId}`);
}

/**
 * Synchronizes observations for a single event from iNaturalist to Firebase.
 * ALWAYS FULL SYNC - No incremental sync to avoid timing issues with iNaturalist.
 * @param {FirebaseFirestore.Firestore} db - Firestore database instance
 * @param {WebflowEvent} event - The event to synchronize
 * @return {Promise<void>} Promise that resolves when synchronization is complete
 */
async function syncSingleEvent(
  db: FirebaseFirestore.Firestore,
  event: WebflowEvent
): Promise<void> {
  const slug = event.fieldData.slug;
  const projectId = event.fieldData["project-id"];
  const startTime = new Date(event.fieldData["exact-time-the-blitz-game-will-start"]);
  const endTime = new Date(startTime.getTime() + EVENT_DURATION_MS);

  console.log(`[syncObservations] Full sync for event ${slug} from ${startTime.toISOString()} to ${endTime.toISOString()}`);

  try {
    console.log(`[syncObservations] Fetching current observation IDs for event ${slug}`);
    // ALWAYS FULL SYNC: Pass null to never use updated_since parameter
    const iNatObservations = await fetchINatObservations(
      projectId,
      startTime,
      endTime
    );

    console.log(`[syncObservations] Found ${iNatObservations.length} total observations for event ${slug}`);

    await processEventObservations(db, event, iNatObservations);

    await recalculateStatsForEvent(db, slug);

    console.log(`[syncObservations] Successfully processed event ${slug} with full sync`);
  } catch (error) {
    console.error(`[syncObservations] Error processing event ${slug}:`, error);
    throw error;
  }
}

/**
 * Scheduled function to sync observations from iNaturalist to Firebase.
 * Runs every 1 minutes to fetch and update observation data for recent events.
 * ALWAYS FULL SYNC approach for reliability.
 */
export const syncObservations = onSchedule(
  {
    schedule: "every 1 minutes",
    timeZone: "UTC",
    region: "europe-west2",
    secrets: ["WEBFLOW_ACCESS_TOKEN"],
  },
  async (): Promise<void> => {
    console.log("[syncObservations] Starting full sync process");

    const db = admin.firestore();

    try {
      const events = await fetchRecentWebflowEvents();
      console.log(`[syncObservations] Found ${events.length} events to process with full sync`);

      // Process events sequentially
      for (const event of events) {
        await syncSingleEvent(db, event);
      }

      console.log("[syncObservations] All events processed successfully with full sync");
    } catch (error) {
      console.error("[syncObservations] Critical error in sync process:", error);
      throw error; // Re-throw to trigger Cloud Functions retry
    }
  }
);
