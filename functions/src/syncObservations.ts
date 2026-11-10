// functions/src/syncObservations.ts

import { onSchedule } from "firebase-functions/v2/scheduler";
import { CallableRequest, HttpsError, onCall } from "firebase-functions/v2/https";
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
import { refreshHubStatsForEvent } from "./hubStats";
import { refreshBadgesForEvent } from "./badges";
import { fetchSpeciesCount, tallyFetched, writeEventStats } from "./eventStats";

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
 * iNat continues for several days after a bioblitz as IDs are added by
 * other users; client wants visible league-table movement during that
 * window, so we poll every 15 minutes (June 2026 client call).
 */
const POST_EVENT_POLL_INTERVAL_MS = 15 * 60 * 1000;
/**
 * Stop syncing an event this long after its end time. Per the client
 * (June 2026), 5 days captures the bulk of post-event community-ID drift;
 * anything later we accept as stale in exchange for the cost saving.
 */
const POST_EVENT_GRACE_MS = 5 * 24 * 60 * 60 * 1000;
/** A full reconciliation re-fetch runs at least this often per event. */
const FULL_RECONCILE_INTERVAL_MS = 10 * 60 * 1000;
/**
 * Cap on never-synced past events backfilled per scheduler tick. Protects
 * iNat from a surge when the umbrella suddenly contains many old projects
 * that have no observations in Firestore yet (e.g. first deploy after this
 * fix lands). Backfilled events become dormant after one full reconcile, so
 * the queue drains over a handful of ticks.
 */
const MAX_HISTORICAL_BACKFILLS_PER_TICK = 5;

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
 * Ranks that get the single-level parent-walk fallback when the leaf taxon
 * isn't in the dataset (June 2026 client clarification — keeps the per-obs
 * display points consistent with the engine's `assignPoints`).
 */
const FINE_RANKS_FOR_PARENT_WALK = new Set<string>([
  "subspecies",
  "variety",
  "complex",
]);

/**
 * Resolve the rarity-points value for the per-observation display column.
 * Implements the same chain the scoring engine uses:
 *
 *   1. Direct dataset hit on `taxonId`.
 *   2. If rank is subspecies/variety/complex, walk to the last id in
 *      `ancestry` and try that.
 *   3. Fallback, which depends on the record's quality grade: 200 once it is
 *      research grade (the R reference's out-of-range sentinel, confirmed by
 *      the client on 2026-11-10), 0 before that.
 *
 * @param {number | null | undefined} taxonId iNat taxon ID
 * @param {string | undefined} rank lowercase iNat rank, e.g. "species"
 * @param {string | null | undefined} ancestry slash-separated ancestry chain
 * @param {boolean} researchGrade whether iNat calls the record research grade
 * @return {number} points in the 1-100 range, or the matching fallback
 */
function pointsForTaxon(
  taxonId: number | null | undefined,
  rank?: string,
  ancestry?: string | null,
  researchGrade = false,
): number {
  const fallback = researchGrade ?
    DATASET.fallbackUnknownResearch :
    DATASET.fallbackUnknown;
  if (taxonId == null) return fallback;
  const direct = DATASET.lookup.get(taxonId);
  if (direct != null) return direct;
  if (rank && FINE_RANKS_FOR_PARENT_WALK.has(rank.toLowerCase()) && ancestry) {
    const parts = ancestry.split("/");
    for (let i = parts.length - 1; i >= 0; i -= 1) {
      const n = Number(parts[i]);
      if (!Number.isFinite(n)) continue;
      const parent = DATASET.lookup.get(n);
      if (parent != null) return parent;
      break;
    }
  }
  return fallback;
}

/** Firestore collection caching community-taxon ancestry strings fetched
 *  live from iNat for taxa outside the bundled rarity dataset. */
const TAXON_ANCESTRY_COLLECTION = "taxonAncestry";
/** iNat's `/v1/taxa/<id1>,<id2>,...` batch endpoint accepts up to 30 ids. */
const INAT_TAXA_BATCH_SIZE = 30;

interface INatTaxonAncestryResponse {
  results?: Array<{ id: number; ancestor_ids?: number[]; ancestry?: string; rank?: string }>;
}

/**
 * Per-taxon facts the sync pipeline needs alongside the ancestry chain.
 * `rank` powers the new subspecies/variety/complex parent-walk fallback in
 * the scoring engine (June 2026 client clarification). Both fields are
 * optional so callers degrade gracefully for entries cached before this
 * change was rolled out.
 */
interface TaxonFacts {
  ancestry: string;
  rank?: string;
}

/**
 * Fetch community-taxon ancestry + rank from iNat in batches. Used as the
 * last-resort source when a community_taxon_id isn't in either the bundled
 * rarity dataset or the persisted Firestore cache. Each chunk is at most
 * INAT_TAXA_BATCH_SIZE ids. Failures are logged but never thrown — unresolved
 * taxa simply don't appear in the returned map.
 *
 * @param {number[]} ids unique iNat taxon ids to resolve
 * @return {Promise<Map<number, TaxonFacts>>} facts-by-id (ancestry + rank)
 */
async function fetchTaxonAncestriesFromINat(ids: number[]): Promise<Map<number, TaxonFacts>> {
  const out = new Map<number, TaxonFacts>();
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
        let ancestry = "";
        if (Array.isArray(t.ancestor_ids) && t.ancestor_ids.length > 0) {
          ancestry = t.ancestor_ids.join("/");
        } else if (typeof t.ancestry === "string" && t.ancestry.length > 0) {
          ancestry = t.ancestry;
        }
        if (ancestry.length === 0) continue;
        const rank = typeof t.rank === "string" && t.rank.length > 0 ? t.rank : undefined;
        out.set(t.id, { ancestry, rank });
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
): Promise<Map<number, TaxonFacts>> {
  const resolved = new Map<number, TaxonFacts>();
  if (ids.length === 0) return resolved;

  // Tier 1 — bundled dataset. The dataset doesn't carry rank, but if a
  // taxon is in the dataset the scoring engine takes the direct hit and
  // never reaches the parent-walk branch — so rank is irrelevant here.
  const stillMissing: number[] = [];
  for (const id of ids) {
    const fromDataset = ANCESTRY_BY_TAXON.get(id);
    if (fromDataset) {
      resolved.set(id, { ancestry: fromDataset });
    } else {
      stillMissing.push(id);
    }
  }
  if (stillMissing.length === 0) return resolved;

  // Tier 2 — Firestore cache. Docs written before the rank rollout may
  // lack `rank` — that's fine; the engine falls back to the 200 fallback
  // for fine-rank taxa with unknown rank, same as today's behaviour.
  const refs = stillMissing.map((id) => db.collection(TAXON_ANCESTRY_COLLECTION).doc(String(id)));
  const snaps = await db.getAll(...refs);
  const uncached: number[] = [];
  snaps.forEach((snap, idx) => {
    const id = stillMissing[idx];
    const data = snap.exists ? snap.data() : undefined;
    const ancestry = typeof data?.ancestry === "string" ? data.ancestry : undefined;
    if (ancestry && ancestry.length > 0) {
      const rank = typeof data?.rank === "string" && data.rank.length > 0 ? (data.rank as string) : undefined;
      resolved.set(id, { ancestry, rank });
    } else {
      uncached.push(id);
    }
  });
  if (uncached.length === 0) return resolved;

  // Tier 3 — live iNat fetch + cache write-through. Persist rank alongside
  // ancestry so future ticks can short-circuit on the cache.
  const live = await fetchTaxonAncestriesFromINat(uncached);
  if (live.size > 0) {
    const batch = db.batch();
    for (const [id, facts] of live) {
      resolved.set(id, facts);
      const payload: Record<string, string> = { ancestry: facts.ancestry };
      if (facts.rank) payload.rank = facts.rank;
      batch.set(db.collection(TAXON_ANCESTRY_COLLECTION).doc(String(id)), payload);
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

  const events: SyncEvent[] = [];
  for (const rule of rules) {
    if (rule.operator !== "in_project?" || !rule.project) continue;
    const { startsAt, endsAt } = deriveDates(rule.project.rule_preferences);
    if (!startsAt) continue;
    // Return EVERY sub-project in the umbrella regardless of age. The
    // scheduler decides what to do with each event based on its
    // `eventSyncState`: live events sync every tick, recently-ended events
    // poll hourly, fully-synced past events are dormant (skipped), and past
    // events that have never been synced get a one-shot historical
    // backfill so users browsing past events see observations + results.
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
 * What one pass over a fetched observation list did with it.
 *
 * `stored` counts observations that PASSED the team gate, whether this run
 * wrote them or found them unchanged, so it is the number that should match
 * a count of `observations` docs for the event. `skipped` counts the ones
 * dropped for having no team.
 *
 * These exist because reporting only the fetched count told an admin
 * "Synced 65 observations" while 54 of them were being discarded (Kilve,
 * 2026-09-26), which read as a sync failure and took hours to diagnose.
 */
interface ProcessCounts {
  stored: number;
  skipped: number;
}

/** What one event's sync did, as reported to the scheduler and the admin UI. */
export interface SyncCounts {
  /** Returned by iNaturalist for the event's project and date window. */
  observationsFetched: number;
  /** Of those, the ones that passed the team gate and are now held. */
  observationsStored: number;
  /** Of those, the ones dropped because their iNat login is in no team. */
  observationsSkipped: number;
  /** Observations iNat reported as deleted, via the X-Deleted header. */
  deletedCount: number;
}

/**
 * Processes observations for a single event, updating Firebase with new/changed data.
 * Uses existing updatedAt checking to minimize unnecessary Firebase writes.
 * @param {FirebaseFirestore.Firestore} db - Firestore database instance
 * @param {SyncEvent} event - The event to process
 * @param {Observation[]} iNatObservations - Array of observations from iNaturalist
 * @param {object} opts - Sync options: fullSync flag and header-supplied deleted ids
 * @return {Promise<ProcessCounts>} How many observations were kept and how
 *   many the team gate dropped. `stored + skipped` always equals
 *   `iNatObservations.length`, which is what makes the two comparable.
 */
async function processEventObservations(
  db: FirebaseFirestore.Firestore,
  event: SyncEvent,
  iNatObservations: Observation[],
  opts: { fullSync: boolean; deletedIds: string[]; allowTeamless?: boolean }
): Promise<ProcessCounts> {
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
  let stored = 0;
  let skipped = 0;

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
    // The STABLE iNat id, stored alongside the login but not yet used as a
    // key. Ben's badge doc (2026-10-05) is right that identity should hang
    // off this rather than the username, because a user can rename on iNat
    // and silently detach from their own history. Re-keying reaches auth,
    // teams and every document id, so the client's call on 2026-10-06 was to
    // capture the value now and migrate separately. Recording it is what
    // makes a rename detectable at all.
    const inatUserId: number | null = typeof obs.user?.id === "number" ? obs.user.id : null;
    // iNat users can set a real-name `name` separately from their `login`.
    // Many don't — we fall back to the login on display, but persist the
    // name when present so the league table + observation cards can show
    // it instead of the obscure handle.
    const userName: string | null = typeof obs.user?.name === "string" && obs.user.name.length > 0 ? obs.user.name : null;
    const team: Team | undefined = eventTeams.find((team) => team.members.indexOf(userId) > -1);

    // For live + recently-ended events the team membership IS the gate —
    // we only want obs by users actively playing on our platform. For the
    // historical-backfill bucket (past events, never synced), there are
    // no teams in our DB for events nobody joined in-app, so we accept
    // teamless obs so users can browse the iNat data. `teamId` becomes
    // null in that case; the scoring engine handles teamless obs (no
    // per-team aggregation; per-user + per-taxon still work).
    if (!team && !opts.allowTeamless) {
      skipped++;
      console.log(`[syncObservations] Skipping obs ${id} — user ${userId} does not exist in event`);
      continue;
    }

    // Counted here, past the gate and before the changed/unchanged split: an
    // observation we already hold and do not rewrite is still stored.
    stored++;

    const existing = existingObsMap.get(id);
    const taxonId = obs.taxon?.id ?? null;
    const taxonAncestry = obs.taxon?.ancestry ?? "";
    const taxonRank = typeof obs.taxon?.rank === "string" && obs.taxon.rank.length > 0 ? obs.taxon.rank : null;
    // Per-obs `score` is informational only — the league table aggregation
    // re-scores everything via the engine in `recalculateStatsForEvent`. We
    // still surface the per-taxon points (1-100, with the rank-aware
    // parent-walk fallback for subspecies/variety/complex and the 200
    // fallback otherwise) so observation cards can show a sensible value
    // without re-loading the dataset client-side.
    // One source of truth for the grade: it now chooses the unknown-taxon
    // fallback as well as gating actualScore, and the two must not disagree.
    const isResearchGrade = obs.quality_grade === "research";
    const score = pointsForTaxon(taxonId, taxonRank ?? undefined, taxonAncestry, isResearchGrade);
    const actualScore: number | null = isResearchGrade ? score : null;
    const photo = obs.taxon && obs.taxon.default_photo && obs.taxon.default_photo.license_code ? obs.taxon.default_photo.medium_url : null;
    const communityTaxonId: number | null =
      typeof (obs as { community_taxon_id?: number }).community_taxon_id === "number" ?
        (obs as { community_taxon_id?: number }).community_taxon_id ?? null :
        null;
    const communityFacts = communityTaxonId != null ? communityAncestry.get(communityTaxonId) : undefined;
    const communityTaxonAncestry: string | null = communityFacts?.ancestry ?? null;
    const communityTaxonRank: string | null = communityFacts?.rank ?? null;

    const updates = {
      eventId: slug,
      userId,
      inatUserId,
      userName,
      taxonId,
      taxonAncestry,
      taxonRank,
      communityTaxonId,
      communityTaxonAncestry,
      communityTaxonRank,
      name: obs.taxon?.preferred_common_name ?? obs.taxon?.name ?? "unknown",
      scientificName: obs.taxon?.name ?? null,
      // iNat returns photo URLs with the "square" thumbnail variant by
      // default (~75x75). That's exactly what we want on the obs cards —
      // the card thumbnail is 84px square with object-fit: cover. Keeping
      // the square keeps Firestore + image transfer payloads small.
      imageUrl: obs.photos[0]?.url ?? null,
      taxonImg: photo,
      score,
      actualScore,
      // Persisted because re-scoring (recalculateStatsForEvent, and any
      // rebuild) works from this document and cannot ask iNat again. Before
      // this field, grade was only inferable from `actualScore != null`,
      // which is circular now that grade decides the fallback.
      qualityGrade: obs.quality_grade ?? null,
      timestamp: obs.created_at,
      updatedAt: obs.updated_at, // Store the iNat updated timestamp
      teamId: team ? team.teamId : null,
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
        (existingData.taxonRank ?? null) !== taxonRank ||
        (existingData.communityTaxonId ?? null) !== communityTaxonId ||
        (existingData.communityTaxonAncestry ?? null) !== communityTaxonAncestry ||
        (existingData.communityTaxonRank ?? null) !== communityTaxonRank ||
        (existingData.userName ?? null) !== userName ||
        // A record reaching research grade changes both its score and its
        // chip, and `updatedAt` alone would not always catch it.
        (existingData.qualityGrade ?? null) !== (obs.quality_grade ?? null) ||
        // Backfills `inatUserId` onto observations stored before it existed,
        // the first time their event re-syncs.
        (existingData.inatUserId ?? null) !== inatUserId ||
        existingData.imageUrl !== updates.imageUrl;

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

  if (skipped > 0) {
    console.log(
      `[syncObservations] Event ${slug}: kept ${stored}, skipped ${skipped} ` +
      "observation(s) whose iNat login is in no team for this event"
    );
  }

  return { stored, skipped };
}

/** What one stats recalculation produced. */
interface EventRecalcResult {
  /** Every stored observation for the event, for the badge rollup. */
  observations: FirebaseFirestore.DocumentData[];
  /** Rarity points: the sum of every participant's research-grade total. */
  score: number;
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
): Promise<EventRecalcResult> {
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
  const userAgg: Record<string, { observationCount: number; potentialScore: number; actualScore: number; userName: string | null }> = {};
  const teamAgg: Record<string, { observationCount: number; potentialScore: number; actualScore: number }> = {};
  const creatureAgg: Record<number, { commonName: string; latinName: string; imageUrl: string | null; count: number; score: number }> = {};

  // Initialize all users and teams with zero stats
  allUserIds.forEach((userId) => {
    userAgg[userId] = { observationCount: 0, potentialScore: 0, actualScore: 0, userName: null };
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

    userAgg[obs.userId] ??= { observationCount: 0, potentialScore: 0, actualScore: 0, userName: null };
    userAgg[obs.userId].observationCount++;
    // First non-empty userName wins. iNat users can change their display
    // name; we don't try to resolve a "canonical" one — any obs that
    // carries a name is good enough for the leaderboard row.
    if (!userAgg[obs.userId].userName && typeof obs.userName === "string" && obs.userName.length > 0) {
      userAgg[obs.userId].userName = obs.userName;
    }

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
      taxonRank: typeof obs.taxonRank === "string" && obs.taxonRank.length > 0 ? obs.taxonRank : undefined,
      communityTaxonId: typeof obs.communityTaxonId === "number" ? obs.communityTaxonId : null,
      communityTaxonAncestry: typeof obs.communityTaxonAncestry === "string" ? obs.communityTaxonAncestry : null,
      communityTaxonRank: typeof obs.communityTaxonRank === "string" && obs.communityTaxonRank.length > 0 ? obs.communityTaxonRank : undefined,
      observedAt: typeof obs.timestamp === "string" ? obs.timestamp : new Date(0).toISOString(),
      // `qualityGrade` for documents written since 2026-11-10. Older ones
      // predate the field, so fall back to actualScore being present, which
      // is what the sync set for a research-grade record at the time.
      researchGrade: typeof obs.qualityGrade === "string" ?
        obs.qualityGrade === "research" :
        obs.actualScore != null,
    });
  }

  // R-faithful aggregation: leaf prune + dedup per user, then re-run per team
  // across the union of its members' observations. `total` populates
  // potentialScore; `verified` populates actualScore.
  const scoringResult = scoreObservations(rawObservations, DATASET);
  for (const [userId, breakdown] of scoringResult.perUser) {
    userAgg[userId] ??= { observationCount: 0, potentialScore: 0, actualScore: 0, userName: null };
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
      const existing = userStatsQuery.docs[0].data();
      const hasChanged =
      existing.potentialScore != stats.potentialScore ||
      existing.actualScore != stats.actualScore ||
      existing.observationCount != stats.observationCount ||
      (existing.userName ?? null) !== stats.userName;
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

  // `score` is the same fold the hub rollup uses: the sum of every
  // participant's research-grade total. Returned rather than re-derived by
  // the caller, which would mean reading `userStats` again for numbers that
  // were in hand here.
  const score = Object.values(userAgg)
    .reduce((sum, stats) => sum + (stats.actualScore ?? 0), 0);

  // Observations are handed to refreshBadgesForEvent so it does not re-read
  // the same set.
  return { observations: allObsSnap.docs.map((d) => d.data()), score };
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
 * @param {object} [opts] - Optional per-call flags
 * @param {boolean} [opts.allowTeamless] - When true, obs by iNat users with
 *   no team in this event are still written (with `teamId: null`). Used by
 *   the historical-backfill scheduler bucket so past events users want to
 *   browse populate even if no app users joined them.
 * @return {Promise<SyncCounts>} Per-event sync metrics. `observationsFetched`
 *   is what iNaturalist returned; `observationsStored` is what survived the
 *   team gate. They differ whenever someone recorded without joining a team,
 *   and only reporting the first one hides that entirely.
 */
async function syncSingleEvent(
  db: FirebaseFirestore.Firestore,
  event: SyncEvent,
  state: SyncState,
  opts: { allowTeamless?: boolean } = {}
): Promise<SyncCounts> {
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
  let counts: ProcessCounts;

  if (needsFull) {
    console.log(`[syncObservations] Full reconciliation for event ${slug}`);
    const full = await fetchPages(projectId, startTime, endTime, 0);
    observations = full.observations;
    deletedIds = full.deletedIds;
    counts = await processEventObservations(db, event, observations, { fullSync: true, deletedIds, allowTeamless: opts.allowTeamless });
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
    counts = await processEventObservations(db, event, observations, { fullSync: false, deletedIds, allowTeamless: opts.allowTeamless });
  }

  // The returned observations are handed to the badge rollup below rather
  // than letting it re-query. The scheduler runs every minute, so on a live
  // event with thousands of records that second identical read was thousands
  // of wasted reads per minute for as long as the event stayed live.
  const recalc = await recalculateStatsForEvent(db, slug);
  const eventObservations = recalc.observations;

  // Headline figures for the "Latest BioBlitz" card.
  //
  // FULL RECONCILE ONLY. `observations` is the complete set for the project
  // and window on this branch, and only on this branch: an incremental sync
  // holds just the rows above the cursor, so tallying that would report a
  // handful of records for an event with hundreds. A full reconcile runs at
  // least every 10 minutes while an event is live or recent, which is fresh
  // enough for a summary card.
  //
  // Writing the whole doc together, rather than updating `score` on every
  // incremental tick, keeps every field on the card computed from the same
  // moment. A card whose points moved while its record count stood still
  // would look broken.
  if (needsFull) {
    const tally = tallyFetched(observations);
    const species = await fetchSpeciesCount(projectId, startTime, endTime);
    await writeEventStats(db, slug, {
      records: tally.records,
      people: tally.people,
      // Passed through as null when iNaturalist could not be asked. Storing 0
      // would claim the event found nothing, which is a different statement
      // and a wrong one; the card drops the figure instead.
      species,
      score: recalc.score,
    });
  }

  // Roll the fresh per-event stats up into this event's hub so the hubs tab
  // stays live during an event. Scoped to one hub, and a no-op for events
  // with no attribution yet — rebuildHubStats is what creates those. It
  // swallows its own errors: a stats rollup must never fail a sync.
  await refreshHubStatsForEvent(db, slug);

  // Raise any badge tiers this sync has earned. Same contract as the hub
  // rollup above: scoped to the users who recorded at this event, and it
  // swallows its own errors so a rollup can never fail the sync.
  await refreshBadgesForEvent(db, slug, eventObservations);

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

  console.log(
    `[syncObservations] Processed event ${slug}: ${observations.length} fetched, ` +
    `${counts.stored} stored, ${counts.skipped} skipped, ${deletedIds.length} deletions`
  );
  return {
    observationsFetched: observations.length,
    observationsStored: counts.stored,
    observationsSkipped: counts.skipped,
    deletedCount: deletedIds.length,
  };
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
      const historicalBackfill: { event: SyncEvent; state: SyncState }[] = [];
      const graceCutoff = now - POST_EVENT_GRACE_MS;

      for (const event of events) {
        const state = await loadSyncState(db, event.slug);
        const start = new Date(event.startsAt).getTime();
        const end = endTimeOf(event).getTime();

        if (start <= now && now <= end) {
          active.push({ event, state });
          continue;
        }

        if (end < now) {
          // Past event. Three sub-buckets:
          //   1. Dormant — outside grace AND fully synced before → skip.
          //   2. Historical backfill — outside grace AND never fully synced
          //      → one-shot full reconcile so users can browse it.
          //   3. Recently ended — inside grace → hourly poll for late
          //      community-ID drift.
          if (end < graceCutoff) {
            if (state.lastFullSyncAt !== null) continue;
            historicalBackfill.push({ event, state });
            continue;
          }
          if (state.lastSyncAt === null || now - state.lastSyncAt >= POST_EVENT_POLL_INTERVAL_MS) {
            idleDue.push({ event, state });
          }
          continue;
        }

        // Pre-event (start > now). Short idle interval so we pick up
        // promptly when the start moment arrives.
        if (state.lastSyncAt === null || now - state.lastSyncAt >= IDLE_POLL_INTERVAL_MS) {
          idleDue.push({ event, state });
        }
      }

      // Cap historical backfills per tick — drains the queue over a few
      // ticks if the umbrella has many never-synced past events.
      const backfillsThisTick = historicalBackfill.slice(0, MAX_HISTORICAL_BACKFILLS_PER_TICK);

      if (active.length === 0 && idleDue.length === 0 && backfillsThisTick.length === 0) {
        logger.info("[syncObservations] no active events", {
          duration_ms: Date.now() - startedAt,
        });
        return;
      }

      let observationsFetched = 0;
      let deletedCount = 0;

      // Sync every event that is due. Historical backfill events run with
      // allowTeamless: true so iNat data from users who never joined the
      // event in our app is still written — the goal of backfill is to
      // populate browsable past-event observations.
      for (const { event, state } of [...active, ...idleDue]) {
        const result = await syncSingleEvent(db, event, state);
        observationsFetched += result.observationsFetched;
        deletedCount += result.deletedCount;
      }
      for (const { event, state } of backfillsThisTick) {
        const result = await syncSingleEvent(db, event, state, { allowTeamless: true });
        observationsFetched += result.observationsFetched;
        deletedCount += result.deletedCount;
      }

      const metrics = getMetrics();
      logger.info("[syncObservations] run complete", {
        activeEvents: active.length,
        idleEvents: idleDue.length,
        historicalBackfills: backfillsThisTick.length,
        historicalBackfillBacklog: historicalBackfill.length - backfillsThisTick.length,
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

/** What forceEventSync hands back to the admin UI. */
type ForceSyncResult = SyncCounts;

/**
 * Admin-triggered full re-sync of one event.
 *
 * Exists because the scheduler deliberately gives up on old events: a past
 * event is dormant once `end < now - POST_EVENT_GRACE_MS` and it has been
 * fully synced at least once, after which nothing re-reads it, ever. Late
 * uploads and late team joins therefore strand observations permanently, with
 * hand-editing Firestore as the only recovery. This is that recovery, minus
 * the console.
 *
 * Reuses `loadSyncState` and `syncSingleEvent` rather than reimplementing any
 * sync logic — which is why this lives in this file rather than its own.
 */
export const forceEventSync = onCall(
  {
    region: "europe-west2",
    timeoutSeconds: 300,
    memory: "512MiB",
  },
  async (request: CallableRequest<{ eventSlug?: string }>): Promise<ForceSyncResult> => {
    if (!request.auth) {
      throw new HttpsError("failed-precondition", "Authentication required");
    }

    const db = admin.firestore();

    // The real gate. The client also checks `admins/{uid}` to decide whether
    // to render the button, but that is cosmetic — this is what stops a
    // non-admin calling the callable directly.
    const uid = request.auth.uid;
    const adminSnap = await db.doc(`admins/${uid}`).get();
    if (!adminSnap.exists) {
      logger.warn("[forceEventSync] non-admin attempt", { uid });
      throw new HttpsError("permission-denied", "Admin access required");
    }

    const slug = request.data?.eventSlug;
    if (!slug || typeof slug !== "string") {
      throw new HttpsError("invalid-argument", "eventSlug is required");
    }

    const events = await fetchRecentEvents();
    const event = events.find((e) => e.slug === slug);
    if (!event) {
      throw new HttpsError("not-found", `Event ${slug} not found in the umbrella project`);
    }

    const state = await loadSyncState(db, slug);

    logger.info("[forceEventSync] starting", {
      uid,
      slug,
      lastSyncAt: state.lastSyncAt,
      lastFullSyncAt: state.lastFullSyncAt,
      lastInatObservationId: state.lastInatObservationId,
    });

    // Passing lastFullSyncAt: null forces `needsFull` inside syncSingleEvent,
    // so it refetches from id 0. That bypasses BOTH guards that would
    // otherwise make this a no-op: the dormancy rule (which never even calls
    // us here) and the `id_above` cursor, which hides observations that
    // entered the project with an id below the high-water mark — exactly what
    // happens when someone joins the project after the event.
    //
    // `allowTeamless` is deliberately NOT set: keeping the team gate means
    // observations are written with their correct teamId. Relaxing it would
    // write teamId: null and quietly drop them out of team scoring.
    const result = await syncSingleEvent(db, event, { ...state, lastFullSyncAt: null });

    logger.info("[forceEventSync] complete", { uid, slug, ...result });

    // Returned whole: the stored and skipped counts are the point of the
    // admin's re-sync, not a detail of it.
    return result;
  },
);
