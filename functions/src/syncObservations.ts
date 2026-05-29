// functions/src/syncObservations.ts

import { onSchedule } from "firebase-functions/v2/scheduler";
import * as logger from "firebase-functions/logger";
import * as admin from "firebase-admin";
import * as ukScores from "./assets/uk_score.json";
import { Observation, Response } from "./models/inat";
import {
  getMetrics,
  inatFetch,
  recordPage,
  resetMetrics,
} from "./services/inat-client";

// Constants
const EVENT_DURATION_MS = 90 * 60 * 1000;
const FOUR_DAYS_MS = 4 * 24 * 60 * 60 * 1000;
const INAT_PAGE_SIZE = 200;
const MAX_BATCH_SIZE = 500;
const UMBRELLA_PROJECT_ID = 220230;
// iNat API base. Overridable via INAT_API_BASE so the load-test harness can
// point the sync pipeline at a local mock server.
const INAT_API = process.env.INAT_API_BASE || "https://api.inaturalist.org/v1";

// Adaptive-polling intervals.
/** Idle (not-currently-live) events are synced at most this often. */
const IDLE_POLL_INTERVAL_MS = 5 * 60 * 1000;
/** A full reconciliation re-fetch runs at least this often per event. */
const FULL_RECONCILE_INTERVAL_MS = 10 * 60 * 1000;

type Team = { teamId: string; members: string[]};
// Types
type UkScoreRow = { id: number; ukCount: number; [key: string]: unknown };

// Subset of AppEvent that the sync pipeline needs. Sourced from iNat's
// umbrella project — see fetchRecentEvents below.
type SyncEvent = {
  slug: string;
  inatProjectId: string;
  startsAt: string;
  endsAt?: string;
};

// Sync cursor state lives in its own collection — never on events/{slug},
// which is the client-owned membership doc (date/members/inatIds/participants)
// guarded by firestore.rules. Mixing sync fields in would break joins and
// crash readers that expect `members`.
const SYNC_STATE_COLLECTION = "eventSyncState";

/** Cursor / timing state persisted in eventSyncState/{slug}. */
type SyncState = {
  lastInatObservationId: number;
  lastSyncAt: number | null;
  lastFullSyncAt: number | null;
};

/** Observations + deletions returned by a paginated iNat fetch. */
type FetchResult = {
  observations: Observation[];
  deletedIds: string[];
  pageCount: number;
};

interface INatRulePreference { field: string; value: string | boolean | number; }
interface INatChildProject {
  id: number;
  slug: string;
  rule_preferences?: INatRulePreference[];
}
interface INatProjectRule {
  operator: string;
  project?: INatChildProject;
}
interface INatUmbrella {
  project_observation_rules?: INatProjectRule[];
}


// Helper functions
/**
 * Retrieves the UK observation count for a given taxon ID.
 * @param {number} taxonId - The taxon identifier
 * @return {number} The UK observation count for the taxon
 */
function getUkCount(taxonId: number): number {
  const mod = ukScores as { default?: UkScoreRow[] } | UkScoreRow[];
  const ukScoreArray: UkScoreRow[] = Array.isArray(mod) ?
    mod :
    (mod.default ?? []);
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
 * Read a single rule_preferences value as a string.
 * @param {INatRulePreference[] | undefined} prefs raw preferences array
 * @param {string} field preference name (e.g. "d1")
 * @return {string | undefined} preference value or undefined
 */
function findRulePref(prefs: INatRulePreference[] | undefined, field: string): string | undefined {
  const match = prefs?.find((p) => p.field === field);
  if (!match) return undefined;
  return typeof match.value === "string" ? match.value : String(match.value);
}

/**
 * Map iNat rule_preferences date fields to ISO start/end strings.
 * Mirrors the logic in events.ts so frontend and sync agree on event timing.
 * @param {INatRulePreference[] | undefined} prefs raw preferences array
 * @return {object} derived ISO date range with startsAt + optional endsAt
 */
function deriveDates(prefs: INatRulePreference[] | undefined): { startsAt: string; endsAt?: string } {
  const d1 = findRulePref(prefs, "d1");
  const d2 = findRulePref(prefs, "d2");
  if (d1) {
    return { startsAt: new Date(d1).toISOString(), endsAt: d2 ? new Date(d2).toISOString() : undefined };
  }
  const observedOn = findRulePref(prefs, "observed_on");
  if (observedOn) {
    return {
      startsAt: new Date(`${observedOn}T00:00:00Z`).toISOString(),
      endsAt: new Date(`${observedOn}T23:59:59Z`).toISOString(),
    };
  }
  return { startsAt: "" };
}

/**
 * Resolve an event's end time, falling back to a fixed window when iNat
 * supplies only a start time.
 * @param {SyncEvent} event - The event to resolve
 * @return {Date} The event end time
 */
function endTimeOf(event: SyncEvent): Date {
  const start = new Date(event.startsAt);
  return event.endsAt ?
    new Date(event.endsAt) :
    new Date(start.getTime() + EVENT_DURATION_MS);
}

/**
 * Fetches recent bioblitz events from iNaturalist (umbrella project sub-projects)
 * whose start time falls within the last 4 days.
 * @return {Promise<SyncEvent[]>} array of recent events ready for sync
 */
async function fetchRecentEvents(): Promise<SyncEvent[]> {
  const url = `${INAT_API}/projects/${UMBRELLA_PROJECT_ID}?rule_details=true`;
  const { res } = await inatFetch(url);
  if (!res.ok) {
    throw new Error(`[syncObservations] iNat HTTP ${res.status} fetching umbrella ${UMBRELLA_PROJECT_ID}`);
  }
  const payload = await res.json() as { results?: INatUmbrella[] };
  const umbrella = payload.results?.[0];
  const rules = umbrella?.project_observation_rules ?? [];

  const now = new Date();
  // Base the window on midnight today so events are picked up consistently
  // regardless of the exact minute the schedule fires.
  const fourDaysAgo = new Date(new Date().setHours(0, 0, 0, 0) - FOUR_DAYS_MS);

  const events: SyncEvent[] = [];
  for (const rule of rules) {
    if (rule.operator !== "in_project?" || !rule.project) continue;
    const { startsAt, endsAt } = deriveDates(rule.project.rule_preferences);
    if (!startsAt) continue;
    const start = new Date(startsAt);
    // Sync any event that is currently live or ended within the recent window.
    // Filtering on start alone misses long-running test events whose d1 is
    // weeks ago but whose d2 is still in the future — those need to keep
    // syncing while observations are being added.
    const end = endsAt ? new Date(endsAt) : new Date(start.getTime() + EVENT_DURATION_MS);
    if (end < fourDaysAgo || start > now) continue;
    events.push({
      slug: rule.project.slug,
      inatProjectId: String(rule.project.id),
      startsAt,
      endsAt,
    });
  }
  return events;
}

/**
 * Walks paginated iNat observations using cursor pagination (id_above),
 * ordered by id ascending. All calls pass through the rate-limited client.
 * Any `X-Deleted-Observations` header values are collected for the caller.
 * @param {string} projectId - The iNaturalist project identifier
 * @param {Date} startTime - Start of the observation window
 * @param {Date} endTime - End of the observation window
 * @param {number} startIdAbove - iNat id to page above (0 = from the start)
 * @param {string} [updatedSince] - Optional ISO timestamp to filter modified observations
 * @return {Promise<FetchResult>} observations, deleted ids and page count
 */
export async function fetchPages(
  projectId: string,
  startTime: Date,
  endTime: Date,
  startIdAbove: number,
  updatedSince?: string
): Promise<FetchResult> {
  let allObservations: Observation[] = [];
  const deletedIds = new Set<string>();
  let pageCount = 0;
  let idAbove = startIdAbove;
  let hasMore = true;

  while (hasMore) {
    const params = new URLSearchParams({
      project_id: projectId,
      d1: startTime.toISOString(),
      d2: endTime.toISOString(),
      per_page: String(INAT_PAGE_SIZE),
      order: "asc",
      order_by: "id",
      id_above: String(idAbove),
    });
    if (updatedSince) params.set("updated_since", updatedSince);

    const url = `${INAT_API}/observations?${params.toString()}`;
    const { res, headers } = await inatFetch(url, {
      headers: { "Cache-Control": "no-cache" },
    });
    if (!res.ok) {
      throw new Error(`[syncObservations] iNat HTTP ${res.status} fetching observations`);
    }

    const body = await res.json() as Response;
    if (!body.results || !Array.isArray(body.results)) {
      throw new Error("Unexpected response format");
    }
    recordPage();
    pageCount++;

    const deletedHeader = headers.get("X-Deleted-Observations");
    if (deletedHeader) {
      deletedHeader
        .split(",")
        .map((id) => id.trim())
        .filter((id) => id.length > 0)
        .forEach((id) => deletedIds.add(id));
    }

    allObservations = allObservations.concat(body.results);
    hasMore = body.results.length === INAT_PAGE_SIZE;
    if (body.results.length > 0) {
      idAbove = body.results.reduce((max, obs) => Math.max(max, obs.id), idAbove);
    }
  }

  return { observations: allObservations, deletedIds: [...deletedIds], pageCount };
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

  // Team docs are stored at `teams/${eventId}_${code}` for cross-event
  // collision safety, but the client (and the observation/teamStats records
  // it reads) keys off the bare 4-digit code. Strip the prefix here so every
  // downstream consumer sees the same id.
  const prefix = `${eventId}_`;
  existingObsSnap.forEach((doc) => {
    const members = doc.data().members;
    if (members.length) {
      const bareId = doc.id.startsWith(prefix) ? doc.id.slice(prefix.length) : doc.id;
      const team: Team = {
        teamId: bareId,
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
 * @param {SyncEvent} event - The event to process
 * @param {Observation[]} iNatObservations - Array of observations from iNaturalist
 * @param {object} opts - Sync options: fullSync flag and header-supplied deleted ids
 * @return {Promise<void>} Promise that resolves when processing is complete
 */
async function processEventObservations(
  db: FirebaseFirestore.Firestore,
  event: SyncEvent,
  iNatObservations: Observation[],
  opts: { fullSync: boolean; deletedIds: string[] }
): Promise<void> {
  const slug = event.slug;
  const eventTeams = await getEventTeamsWithMembers(db, slug);

  // Get all existing observations for this event for deletion/change checking
  const existingObsMap = await getExistingObservationsForEvent(db, slug);

  const obsIds = iNatObservations.map((obs) => String(obs.id));

  let batch = db.batch();
  let opCount = 0;

  /**
   * Commit the current batch when it reaches the Firestore limit.
   * @return {Promise<void>}
   */
  const flushIfFull = async (): Promise<void> => {
    if (opCount >= MAX_BATCH_SIZE) {
      await batch.commit();
      console.log(`[syncObservations] Committed batch of ${opCount} ops for event ${slug}`);
      batch = db.batch();
      opCount = 0;
    }
  };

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

    await flushIfFull();
  }

  // Incremental sync: remove observations iNat explicitly reports as deleted
  // (via the X-Deleted-Observations header) that we currently hold.
  if (!opts.fullSync) {
    for (const delId of opts.deletedIds) {
      const existing = existingObsMap.get(delId);
      if (existing) {
        console.log(`[syncObservations] Deleting obs ${delId} (reported deleted by iNat)`);
        batch.delete(existing.ref);
        opCount++;
        await flushIfFull();
      }
    }
  }

  // Full sync: anything we hold that iNat no longer returns has been removed.
  if (opts.fullSync) {
    for (const [docId, doc] of existingObsMap) {
      if (obsIds.indexOf(docId) === -1) {
        console.log(`[syncObservations] Deleting obs ${docId} not found in current iNat observations`);
        batch.delete(doc.ref);
        opCount++;
        await flushIfFull();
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

    // Per-team aggregation (if team exists). Historical observations may
    // carry a prefixed teamId (`${eventId}_${code}`) from before the
    // prefix-strip fix; normalise here so the aggregation key matches the
    // bare code used everywhere else.
    if (obs.teamId) {
      const obsTeamPrefix = `${eventId}_`;
      const teamKey = obs.teamId.startsWith(obsTeamPrefix) ?
        obs.teamId.slice(obsTeamPrefix.length) :
        obs.teamId;
      teamAgg[teamKey] ??= { observationCount: 0, potentialScore: 0, actualScore: 0 };
      teamAgg[teamKey].observationCount++;
      teamAgg[teamKey].potentialScore += obs.score || 0;
      teamAgg[teamKey].actualScore += obs.actualScore || 0;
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
 * Loads the cursor / timing state stored in eventSyncState/{slug}.
 * @param {FirebaseFirestore.Firestore} db - Firestore database instance
 * @param {string} slug - The event slug
 * @return {Promise<SyncState>} The persisted sync state (defaults when absent)
 */
async function loadSyncState(
  db: FirebaseFirestore.Firestore,
  slug: string
): Promise<SyncState> {
  const snap = await db.doc(`${SYNC_STATE_COLLECTION}/${slug}`).get();
  const data = snap.data() ?? {};
  const lastSync = data.lastSyncAt as admin.firestore.Timestamp | undefined;
  const lastFull = data.lastFullSyncAt as admin.firestore.Timestamp | undefined;
  return {
    lastInatObservationId: typeof data.lastInatObservationId === "number" ? data.lastInatObservationId : 0,
    lastSyncAt: lastSync?.toMillis?.() ?? null,
    lastFullSyncAt: lastFull?.toMillis?.() ?? null,
  };
}

/**
 * Synchronizes observations for a single event from iNaturalist to Firebase.
 * Uses incremental cursor pagination, periodically falling back to a full
 * reconciliation re-fetch so no records are lost.
 * @param {FirebaseFirestore.Firestore} db - Firestore database instance
 * @param {SyncEvent} event - The event to synchronize
 * @param {SyncState} state - The persisted cursor / timing state
 * @return {Promise<{observationsFetched: number, deletedCount: number}>} Per-event sync metrics
 */
async function syncSingleEvent(
  db: FirebaseFirestore.Firestore,
  event: SyncEvent,
  state: SyncState
): Promise<{ observationsFetched: number; deletedCount: number }> {
  const slug = event.slug;
  const projectId = event.inatProjectId;
  const startTime = new Date(event.startsAt);
  const endTime = endTimeOf(event);
  const now = Date.now();

  // A full reconciliation pass runs on the first sync, on a 10-minute cadence,
  // and once after the event has ended — restoring the "zero lost records"
  // guarantee that incremental cursor sync alone cannot give.
  const needsFull =
    state.lastFullSyncAt === null ||
    now - state.lastFullSyncAt >= FULL_RECONCILE_INTERVAL_MS ||
    (endTime.getTime() < now && state.lastFullSyncAt < endTime.getTime());

  let observations: Observation[];
  let deletedIds: string[];

  if (needsFull) {
    console.log(`[syncObservations] Full reconciliation for event ${slug}`);
    const full = await fetchPages(projectId, startTime, endTime, 0);
    observations = full.observations;
    deletedIds = full.deletedIds;
    await processEventObservations(db, event, observations, { fullSync: true, deletedIds });
  } else {
    console.log(`[syncObservations] Incremental sync for event ${slug} from id ${state.lastInatObservationId}`);
    const updatedSince = state.lastSyncAt ? new Date(state.lastSyncAt).toISOString() : undefined;
    // New observations above the stored cursor.
    const fresh = await fetchPages(projectId, startTime, endTime, state.lastInatObservationId);
    // Observations modified since the last sync (catches edits below the cursor).
    const modified = updatedSince ?
      await fetchPages(projectId, startTime, endTime, 0, updatedSince) :
      { observations: [], deletedIds: [], pageCount: 0 };

    const byId = new Map<number, Observation>();
    for (const obs of fresh.observations) byId.set(obs.id, obs);
    for (const obs of modified.observations) byId.set(obs.id, obs);
    observations = [...byId.values()];
    deletedIds = [...new Set([...fresh.deletedIds, ...modified.deletedIds])];
    await processEventObservations(db, event, observations, { fullSync: false, deletedIds });
  }

  await recalculateStatsForEvent(db, slug);

  // Advance the cursor to the highest observation id seen.
  const maxId = observations.reduce(
    (max, obs) => Math.max(max, obs.id),
    state.lastInatObservationId
  );
  const stateUpdate: Record<string, unknown> = {
    lastInatObservationId: maxId,
    lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
  };
  if (needsFull) {
    stateUpdate.lastFullSyncAt = admin.firestore.FieldValue.serverTimestamp();
  }
  await db.doc(`${SYNC_STATE_COLLECTION}/${slug}`).set(stateUpdate, { merge: true });

  console.log(`[syncObservations] Processed event ${slug}: ${observations.length} observations, ${deletedIds.length} deletions`);
  return { observationsFetched: observations.length, deletedCount: deletedIds.length };
}

/**
 * Scheduled function to sync observations from iNaturalist to Firebase.
 * Runs once per minute: live events are synced every run, idle events at
 * most every 5 minutes.
 */
export const syncObservations = onSchedule(
  {
    schedule: "every 1 minutes",
    timeZone: "UTC",
    region: "europe-west2",
    timeoutSeconds: 300,
    memory: "512MiB",
  },
  async (): Promise<void> => {
    const startedAt = Date.now();
    const db = admin.firestore();
    resetMetrics();

    try {
      const events = await fetchRecentEvents();
      const now = Date.now();

      const active: { event: SyncEvent; state: SyncState }[] = [];
      const idleDue: { event: SyncEvent; state: SyncState }[] = [];

      for (const event of events) {
        const state = await loadSyncState(db, event.slug);
        const start = new Date(event.startsAt).getTime();
        const end = endTimeOf(event).getTime();
        if (start <= now && now <= end) {
          active.push({ event, state });
        } else if (state.lastSyncAt === null || now - state.lastSyncAt >= IDLE_POLL_INTERVAL_MS) {
          idleDue.push({ event, state });
        }
      }

      if (active.length === 0 && idleDue.length === 0) {
        logger.info("[syncObservations] no active events", {
          duration_ms: Date.now() - startedAt,
        });
        return;
      }

      let observationsFetched = 0;
      let deletedCount = 0;

      // Sync every event that is due.
      for (const { event, state } of [...active, ...idleDue]) {
        const result = await syncSingleEvent(db, event, state);
        observationsFetched += result.observationsFetched;
        deletedCount += result.deletedCount;
      }

      const metrics = getMetrics();
      logger.info("[syncObservations] run complete", {
        activeEvents: active.length,
        idleEvents: idleDue.length,
        requestCount: metrics.requestCount,
        remainingBudget: metrics.minRemainingBudget,
        pageCount: metrics.pageCount,
        retryCount: metrics.retryCount,
        observationsFetched,
        deletedIds: deletedCount,
        duration_ms: Date.now() - startedAt,
      });
    } catch (error) {
      logger.error("[syncObservations] Critical error in sync process", error);
      throw error; // Re-throw to trigger Cloud Functions retry
    }
  }
);
