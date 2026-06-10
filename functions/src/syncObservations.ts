// functions/src/syncObservations.ts

import { onSchedule } from "firebase-functions/v2/scheduler";
import * as logger from "firebase-functions/logger";
import * as admin from "firebase-admin";
import rarityDataset from "./assets/rarity_scores.json";
import { Observation, Response } from "./models/inat";
import {
  loadDatasetFromFile,
  scoreObservations,
  RawObservation,
  ScoringDataset,
  DatasetFile,
} from "./scoring";
import {
  getMetrics,
  inatFetch,
  recordPage,
  resetMetrics,
} from "./services/inat-client";

// Constants
const EVENT_DURATION_MS = 90 * 60 * 1000;
const INAT_PAGE_SIZE = 200;
const MAX_BATCH_SIZE = 500;
const UMBRELLA_PROJECT_ID = 220230;
// iNat API base. Overridable via INAT_API_BASE so the load-test harness can
// point the sync pipeline at a local mock server.
const INAT_API = process.env.INAT_API_BASE || "https://api.inaturalist.org/v1";

// Adaptive-polling intervals.
/** Pre-event (not-yet-started) events are synced at most this often. */
const IDLE_POLL_INTERVAL_MS = 5 * 60 * 1000;
/**
 * Post-event events are synced at most this often. Community-taxon drift on
 * iNat mostly settles within a few hours of an event ending, so a 1-hour
 * cadence is plenty — and avoids the ~345k Firestore reads per dead event
 * that the previous 5-minute cadence + 10-minute full reconcile produced
 * over the old 4-day grace window.
 */
const POST_EVENT_POLL_INTERVAL_MS = 60 * 60 * 1000;
/**
 * Stop syncing an event this long after its end time. Final community-ID
 * drift settles well inside 24 hours; anything later is rare enough that we
 * accept the staleness in exchange for the cost saving.
 */
const POST_EVENT_GRACE_MS = 24 * 60 * 60 * 1000;
/** A full reconciliation re-fetch runs at least this often per event. */
const FULL_RECONCILE_INTERVAL_MS = 10 * 60 * 1000;

type Team = { teamId: string; members: string[]};

/**
 * Module-scoped scoring dataset. Loaded once per cold start from the bundled
 * `rarity_scores.json` (datasetVersion `rarity_scores2.1.1`). Used for both
 * per-observation point lookup and the R-faithful per-user/per-team
 * aggregation in `recalculateStatsForEvent`. The same lookup is also used to
 * resolve community-taxon ancestry without an extra iNat fetch.
 */
const DATASET: ScoringDataset = loadDatasetFromFile(rarityDataset as DatasetFile);

/**
 * Per-taxon ancestry index built off the bundled dataset. Used to populate
 * `communityTaxonAncestry` on observation docs at write time, so the verified
 * branch of the scoring engine can leaf-prune on the community taxon without
 * needing a follow-up `/v1/taxa/<id>` round-trip. Taxa missing from the
 * dataset resolve to null — the engine treats that as exclude-from-verified.
 */
const ANCESTRY_BY_TAXON: Map<number, string> = (() => {
  const m = new Map<number, string>();
  for (const row of (rarityDataset as DatasetFile).rows) {
    if (typeof row.taxonId === "number" && typeof row.ancestry === "string") {
      m.set(row.taxonId, row.ancestry);
    }
  }
  return m;
})();

/**
 * Resolve the rarity-points value for a single taxon ID. Mirrors the
 * dataset's `lookup` map with the documented `fallbackUnknown` (200) when
 * the taxon isn't present.
 *
 * @param {number | null | undefined} taxonId iNat taxon ID
 * @return {number} points in the 1-100 range, or `fallbackUnknown` (200)
 */
function pointsForTaxon(taxonId: number | null | undefined): number {
  if (taxonId == null) return DATASET.fallbackUnknown;
  return DATASET.lookup.get(taxonId) ?? DATASET.fallbackUnknown;
}

/** Firestore collection caching community-taxon ancestry strings fetched
 *  live from iNat for taxa outside the bundled rarity dataset. */
const TAXON_ANCESTRY_COLLECTION = "taxonAncestry";
/** iNat's `/v1/taxa/<id1>,<id2>,...` batch endpoint accepts up to 30 ids. */
const INAT_TAXA_BATCH_SIZE = 30;

interface INatTaxonAncestryResponse {
  results?: Array<{ id: number; ancestor_ids?: number[]; ancestry?: string }>;
}

/**
 * Fetch community-taxon ancestry strings from iNat in batches. Used as the
 * last-resort source when a community_taxon_id isn't in either the bundled
 * rarity dataset or the persisted Firestore cache. Each chunk is at most
 * INAT_TAXA_BATCH_SIZE ids. Failures are logged but never thrown — unresolved
 * taxa simply don't appear in the returned map.
 *
 * @param {number[]} ids unique iNat taxon ids to resolve
 * @return {Promise<Map<number, string>>} ancestry-by-id, slash-separated
 */
async function fetchTaxonAncestriesFromINat(ids: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (ids.length === 0) return out;
  for (let i = 0; i < ids.length; i += INAT_TAXA_BATCH_SIZE) {
    const chunk = ids.slice(i, i + INAT_TAXA_BATCH_SIZE);
    const url = `${INAT_API}/taxa/${chunk.join(",")}`;
    try {
      const { res } = await inatFetch(url);
      if (!res.ok) {
        logger.warn(`[syncObservations] /v1/taxa HTTP ${res.status} for ${chunk.length} ids`);
        continue;
      }
      const body = (await res.json()) as INatTaxonAncestryResponse;
      for (const t of body.results ?? []) {
        if (typeof t.id !== "number") continue;
        // iNat returns either `ancestor_ids: number[]` (most useful) or, in
        // some endpoint variants, a slash-joined `ancestry: string`. Prefer
        // the array form; fall back to the string.
        if (Array.isArray(t.ancestor_ids) && t.ancestor_ids.length > 0) {
          out.set(t.id, t.ancestor_ids.join("/"));
        } else if (typeof t.ancestry === "string" && t.ancestry.length > 0) {
          out.set(t.id, t.ancestry);
        }
      }
    } catch (err) {
      logger.warn(`[syncObservations] fetchTaxonAncestriesFromINat error for chunk starting ${chunk[0]}`, err);
    }
  }
  return out;
}

/**
 * Resolve community-taxon ancestry strings for a set of ids using a 3-tier
 * lookup chain: bundled rarity dataset → Firestore cache (`taxonAncestry/`)
 * → live iNat fetch. Live-fetched ancestries are written back to the cache
 * so subsequent sync ticks short-circuit on them.
 *
 * R-Shiny scoring depends on the verified branch knowing every obs's
 * community-taxon ancestry to leaf-prune correctly. Returning `null` for an
 * unresolved taxon means the engine will skip that obs in the verified
 * branch, which can hide score from the league table — flagged in Cloud Logs.
 *
 * @param {FirebaseFirestore.Firestore} db Firestore instance
 * @param {number[]} ids unique community-taxon ids referenced by this sync
 *   batch
 * @return {Promise<Map<number, string>>} ancestry-by-id (subset of `ids`
 *   that were resolved; missing ids weren't found anywhere)
 */
async function resolveCommunityAncestries(
  db: FirebaseFirestore.Firestore,
  ids: number[],
): Promise<Map<number, string>> {
  const resolved = new Map<number, string>();
  if (ids.length === 0) return resolved;

  // Tier 1 — bundled dataset.
  const stillMissing: number[] = [];
  for (const id of ids) {
    const fromDataset = ANCESTRY_BY_TAXON.get(id);
    if (fromDataset) {
      resolved.set(id, fromDataset);
    } else {
      stillMissing.push(id);
    }
  }
  if (stillMissing.length === 0) return resolved;

  // Tier 2 — Firestore cache.
  const refs = stillMissing.map((id) => db.collection(TAXON_ANCESTRY_COLLECTION).doc(String(id)));
  const snaps = await db.getAll(...refs);
  const uncached: number[] = [];
  snaps.forEach((snap, idx) => {
    const id = stillMissing[idx];
    const v = snap.exists ? (snap.data()?.ancestry as string | undefined) : undefined;
    if (typeof v === "string" && v.length > 0) {
      resolved.set(id, v);
    } else {
      uncached.push(id);
    }
  });
  if (uncached.length === 0) return resolved;

  // Tier 3 — live iNat fetch + cache write-through.
  const live = await fetchTaxonAncestriesFromINat(uncached);
  if (live.size > 0) {
    const batch = db.batch();
    for (const [id, ancestry] of live) {
      resolved.set(id, ancestry);
      batch.set(db.collection(TAXON_ANCESTRY_COLLECTION).doc(String(id)), { ancestry });
    }
    try {
      await batch.commit();
    } catch (err) {
      logger.warn(`[syncObservations] taxonAncestry cache write failed for ${live.size} entries`, err);
    }
  }
  const stillUnresolved = uncached.filter((id) => !resolved.has(id));
  if (stillUnresolved.length > 0) {
    logger.warn(`[syncObservations] could not resolve ancestry for ${stillUnresolved.length} community taxa`, { ids: stillUnresolved });
  }
  return resolved;
}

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
 * Resolve a date-or-datetime string to an end-of-day ISO timestamp when the
 * input is date-only (`YYYY-MM-DD`). A string that already carries a time
 * component is parsed as-is.
 *
 * @param {string} v iNat rule_preference value
 * @return {string} ISO timestamp suitable for the iNat `d2` query parameter
 */
function endOfDayIfDateOnly(v: string): string {
  const trimmed = v.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}T23:59:59Z`).toISOString();
  }
  return new Date(trimmed).toISOString();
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
    return {
      startsAt: new Date(d1).toISOString(),
      // iNat's d2 rule_preference may be a bare date string (e.g. "2026-05-31")
      // when set via the project admin UI. Plain `new Date("YYYY-MM-DD")` parses
      // that as midnight UTC, which then excludes any obs observed during that
      // calendar day — diverging from the iNat project page (which treats the
      // date inclusively). Pad to end-of-day so the sync window matches.
      endsAt: d2 ? endOfDayIfDateOnly(d2) : undefined,
    };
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
  // Drop events whose end is more than POST_EVENT_GRACE_MS ago. Anything
  // older has had its final community-ID drift absorbed and shouldn't
  // continue burning sync cycles. (Previous behaviour was a 4-day window
  // inherited from the legacy Webflow event-discovery filter — see the
  // docs/usage/usage-viz.html report.)
  const graceCutoff = new Date(now.getTime() - POST_EVENT_GRACE_MS);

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
    if (end < graceCutoff || start > now) continue;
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

  // Resolve community-taxon ancestry up-front so each obs write can populate
  // `communityTaxonAncestry`. Without this, taxa outside the bundled rarity
  // dataset would set the field to null, which the scoring engine treats as
  // "exclude from verified branch" — diverging from R-Shiny.
  const communityTaxonIds: number[] = [];
  const seen = new Set<number>();
  for (const obs of iNatObservations) {
    const ctid = (obs as { community_taxon_id?: number }).community_taxon_id;
    if (typeof ctid === "number" && !seen.has(ctid)) {
      seen.add(ctid);
      communityTaxonIds.push(ctid);
    }
  }
  const communityAncestry = await resolveCommunityAncestries(db, communityTaxonIds);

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
    // Per-obs `score` is informational only — the league table aggregation
    // re-scores everything via the engine in `recalculateStatsForEvent`. We
    // still surface the per-taxon points (1-100, with the dataset fallback
    // of 200 for taxa outside `rarity_scores.json`) so observation cards
    // can show a sensible value without re-loading the dataset client-side.
    const score = pointsForTaxon(taxonId);
    const actualScore: number | null = obs.quality_grade === "research" ? score : null;
    const photo = obs.taxon && obs.taxon.default_photo && obs.taxon.default_photo.license_code ? obs.taxon.default_photo.medium_url : null;
    const communityTaxonId: number | null =
      typeof (obs as { community_taxon_id?: number }).community_taxon_id === "number" ?
        (obs as { community_taxon_id?: number }).community_taxon_id ?? null :
        null;
    const communityTaxonAncestry: string | null = communityTaxonId != null ?
      (communityAncestry.get(communityTaxonId) ?? null) :
      null;

    const updates = {
      eventId: slug,
      userId,
      taxonId,
      taxonAncestry: obs.taxon?.ancestry ?? "",
      communityTaxonId,
      communityTaxonAncestry,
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
      // Only update if the observation has actually changed. Includes the
      // engine-input fields (`taxonAncestry`, `communityTaxonId`,
      // `communityTaxonAncestry`) so legacy obs docs that lack them get
      // backfilled the first time `processEventObservations` rewrites them.
      const existingData = existing.data();
      const hasChanged = !existingData ||
        existingData.updatedAt !== obs.updated_at ||
        existingData.score !== score ||
        existingData.actualScore !== actualScore ||
        existingData.taxonAncestry !== updates.taxonAncestry ||
        (existingData.communityTaxonId ?? null) !== communityTaxonId ||
        (existingData.communityTaxonAncestry ?? null) !== communityTaxonAncestry;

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

  // Initialize aggregation objects. potentialScore/actualScore come from the
  // engine's `total`/`verified` branches; observationCount stays as the raw
  // count of obs the user/team recorded (engine output also exposes a
  // post-prune kept count, but the UI assumes raw count today).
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

  // Per-obs taxon metadata kept aside so per-creature aggregation can use the
  // same name/image that was on the source observation (engine output doesn't
  // carry those — they're display-only fields).
  const taxonMeta = new Map<number, { commonName: string; latinName: string; imageUrl: string | null }>();

  // Historical observations may carry a prefixed teamId
  // (`${eventId}_${code}`) from before the team-doc-id prefix-strip fix.
  // Normalise once here so every downstream consumer (raw-count loop,
  // engine input, perTaxon mapping) sees the bare code.
  const obsTeamPrefix = `${eventId}_`;
  const normaliseTeamId = (raw: unknown): string | null => {
    if (typeof raw !== "string" || raw.length === 0) return null;
    return raw.startsWith(obsTeamPrefix) ? raw.slice(obsTeamPrefix.length) : raw;
  };

  // Engine input + raw-count pass over the observations.
  const rawObservations: RawObservation[] = [];
  for (const doc of allObsSnap.docs) {
    const obs = doc.data();
    const teamKey = normaliseTeamId(obs.teamId);

    userAgg[obs.userId] ??= { observationCount: 0, potentialScore: 0, actualScore: 0 };
    userAgg[obs.userId].observationCount++;

    if (teamKey) {
      teamAgg[teamKey] ??= { observationCount: 0, potentialScore: 0, actualScore: 0 };
      teamAgg[teamKey].observationCount++;
    }

    const taxonId = obs.taxonId as number;
    if (taxonId) {
      currentTaxonIds.add(taxonId);
      if (!taxonMeta.has(taxonId)) {
        taxonMeta.set(taxonId, {
          commonName: obs.name,
          latinName: obs.scientificName,
          imageUrl: obs.taxonImg || null,
        });
      }
    }

    rawObservations.push({
      id: doc.id,
      userId: obs.userId,
      teamId: teamKey,
      taxonId: taxonId,
      taxonAncestry: typeof obs.taxonAncestry === "string" ? obs.taxonAncestry : "",
      communityTaxonId: typeof obs.communityTaxonId === "number" ? obs.communityTaxonId : null,
      communityTaxonAncestry: typeof obs.communityTaxonAncestry === "string" ? obs.communityTaxonAncestry : null,
      observedAt: typeof obs.timestamp === "string" ? obs.timestamp : new Date(0).toISOString(),
    });
  }

  // R-faithful aggregation: leaf prune + dedup per user, then re-run per team
  // across the union of its members' observations. `total` populates
  // potentialScore; `verified` populates actualScore.
  const scoringResult = scoreObservations(rawObservations, DATASET);
  for (const [userId, breakdown] of scoringResult.perUser) {
    userAgg[userId] ??= { observationCount: 0, potentialScore: 0, actualScore: 0 };
    userAgg[userId].potentialScore = breakdown.total;
    userAgg[userId].actualScore = breakdown.verified;
  }
  for (const [teamId, breakdown] of scoringResult.perTeam) {
    teamAgg[teamId] ??= { observationCount: 0, potentialScore: 0, actualScore: 0 };
    teamAgg[teamId].potentialScore = breakdown.total;
    teamAgg[teamId].actualScore = breakdown.verified;
  }
  for (const [taxonId, agg] of scoringResult.perTaxon) {
    const meta = taxonMeta.get(taxonId) ?? { commonName: "unknown", latinName: "", imageUrl: null };
    creatureAgg[taxonId] = {
      commonName: meta.commonName,
      latinName: meta.latinName,
      imageUrl: meta.imageUrl,
      count: agg.count,
      score: agg.points,
    };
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
        } else {
          // Pre-event events get the short idle interval so they pick up
          // promptly when the start moment arrives; post-event events use
          // the long interval since iNat community-ID drift is slow.
          const interval = now > end ? POST_EVENT_POLL_INTERVAL_MS : IDLE_POLL_INTERVAL_MS;
          if (state.lastSyncAt === null || now - state.lastSyncAt >= interval) {
            idleDue.push({ event, state });
          }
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
