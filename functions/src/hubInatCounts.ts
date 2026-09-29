// functions/src/hubInatCounts.ts

import { CallableRequest, HttpsError, onCall } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import * as logger from "firebase-functions/logger";
import * as admin from "firebase-admin";
import { inatFetch } from "./services/inat-client";

/**
 * Hub headline figures, taken from iNaturalist rather than computed.
 *
 * WHY FETCH WHAT WE COULD COUNT. Each figure on the hub page opens the
 * matching list on iNaturalist, so the number and the list have to agree.
 * Ours cannot, in three ways (measured 2026-09-24 on the Ovingdean hub):
 *
 *   - grade      we count every record; the link is research grade only
 *                (1,680 all grades against 1,196 research)
 *   - species    we count distinct taxa of ANY rank, so a record identified
 *                to genus counts; iNat's species view counts leaf taxa
 *                (116 there: 113 species, 2 genus, 1 subfamily)
 *   - scope      we total the events ATTRIBUTED to a hub (story 7.2); the
 *                link totals records whose COORDINATES fall in the hub's
 *                place, which differs in both directions
 *
 * Asking iNat the same question the link asks makes agreement structural
 * rather than lucky. See planning/story 7.3.md.
 */

const INAT_API = "https://api.inaturalist.org/v1";
const UMBRELLA_PROJECT_ID = 220230;

const HUB_STATS_COLLECTION = "hubStats";

/**
 * The first year the project has records for. Years are enumerated rather
 * than read from our own rollups on purpose: iNat knows about records made
 * at a hub's place outside any event we attributed, and those years would
 * otherwise be invisible.
 */
const FIRST_PROJECT_YEAR = 2024;

/**
 * Don't refetch a hub more often than this. The scheduler runs hourly, so
 * this only bites when a run overlaps or a manual refresh has just happened.
 */
export const MIN_REFRESH_INTERVAL_MS = 55 * 60 * 1000;

/**
 * Which quality grade to count.
 *
 * `research` is what every headline figure in the app is about: a record
 * only scores once the community agrees on its ID. `needs_id` is the other
 * side of that — records that can still be confirmed, and so the only ones
 * worth asking anybody to go and look at. `casual` is deliberately absent:
 * those records cannot reach research grade at all, so counting them would
 * invite people to work that changes nothing.
 */
export type InatQualityGrade = "research" | "needs_id";

/** The figures iNaturalist can give us for a hub. */
export interface HubCounts {
  records: number;
  species: number;
  people: number;
  /** Records still waiting for an agreed ID. */
  needsId: number;
}

/**
 * Endpoints hit per hub per period. Surfaced to the admin in the hubs page
 * toast, so it has to stay honest: observations, species_counts, observers,
 * and observations again for the needs-ID tally.
 */
const REQUESTS_PER_PERIOD = 4;

export interface CountQueryOpts {
  /** iNat place id — a hub's `inatPlaceId`. */
  placeId?: number;
  /** Four-digit year. Omit for all time. */
  year?: string;
  /** An iNat login (which is also our Firebase uid) or numeric id. */
  userId?: string;
  /** Defaults to research, the grade every headline figure counts. */
  grade?: InatQualityGrade;
}

/**
 * The filter set, defined once.
 *
 * Every figure we show, and every link we open, must use exactly these
 * filters or the number and the list disagree. The client builds the website
 * equivalent in src/app/models/hub-stats.ts; the two projects cannot import
 * each other, so both are tested against the same cases.
 *
 * @param {CountQueryOpts} opts - what to count
 * @return {URLSearchParams} query for any of the three count endpoints
 */
export function buildCountQuery(opts: CountQueryOpts): URLSearchParams {
  const params = new URLSearchParams();
  params.set("project_id", String(UMBRELLA_PROJECT_ID));
  if (opts.placeId) params.set("place_id", String(opts.placeId));
  if (opts.userId) params.set("user_id", opts.userId);
  // Research grade by default: it is what the app's figures are about, and
  // the only basis on which a figure and the list it links to can agree.
  // `needs_id` is the one other grade worth asking for — see
  // InatQualityGrade.
  params.set("quality_grade", opts.grade ?? "research");
  if (opts.year) {
    params.set("d1", `${opts.year}-01-01`);
    params.set("d2", `${opts.year}-12-31`);
  }
  // We only ever want the tally, never the rows.
  params.set("per_page", "0");
  return params;
}

/**
 * Read `total_results` from one count endpoint.
 *
 * @param {string} path - endpoint path below /v1
 * @param {URLSearchParams} params - from buildCountQuery
 * @return {Promise<number>} the count
 */
async function fetchTotal(path: string, params: URLSearchParams): Promise<number> {
  const { res } = await inatFetch(`${INAT_API}/${path}?${params.toString()}`);
  // inatFetch RETURNS an exhausted 429/5xx rather than throwing, and a bad
  // place id or login comes back as a 422 — all of which land here.
  if (!res.ok) {
    throw new Error(`[hubInatCounts] iNat HTTP ${res.status} for ${path}`);
  }
  const payload = await res.json() as { total_results?: number };
  return payload.total_results ?? 0;
}

/**
 * The three figures for one place and period.
 *
 * @param {number} placeId - the hub's iNat place
 * @param {string} [year] - four-digit year, or all time
 * @return {Promise<HubCounts>} records, species and people
 */
export async function fetchHubCounts(placeId: number, year?: string): Promise<HubCounts> {
  const params = buildCountQuery({ placeId, year });
  const waiting = buildCountQuery({ placeId, year, grade: "needs_id" });
  // All four together, and all four or nothing: the write below is a single
  // merge, so a hub whose needs-ID tally alone had failed would publish a
  // figure that disagreed with the list it opens. Losing the hour costs
  // less, and the schedule comes round again.
  const [records, species, people, needsId] = await Promise.all([
    fetchTotal("observations", params),
    fetchTotal("observations/species_counts", params),
    fetchTotal("observations/observers", params),
    fetchTotal("observations", waiting),
  ]);
  return { records, species, people, needsId };
}

/**
 * Every year the project could hold records for, oldest first.
 *
 * @param {Date} now - current time
 * @return {string[]} four-digit years from the project's first to this one
 */
export function projectYears(now: Date): string[] {
  const years: string[] = [];
  for (let y = FIRST_PROJECT_YEAR; y <= now.getUTCFullYear(); y++) years.push(String(y));
  return years;
}

/** A hub as the refresh sees it. */
export interface RefreshCandidate {
  hubId: string;
  inatPlaceId?: number;
  /** When its figures were last fetched, epoch ms. */
  fetchedAtMs?: number | null;
}

/** One hub's work: the place to ask about and the periods to ask for. */
export interface RefreshJob {
  hubId: string;
  placeId: number;
  /** Four-digit years; all-time is always fetched as well. */
  years: string[];
}

/**
 * Decide which hubs need fetching, and for which periods.
 *
 * Pure, so the age gate and the year list are testable without a network or
 * a Firestore. A hub with no `inatPlaceId` is skipped rather than guessed
 * at — story 7.2 decided that a hub without a place simply has no figures,
 * and pilot hubs deliberately have none.
 *
 * @param {RefreshCandidate[]} hubs - every hub doc
 * @param {Date} now - current time
 * @param {boolean} [force] - ignore the age gate
 * @return {RefreshJob[]} the work to do
 */
export function planCountRefresh(
  hubs: RefreshCandidate[],
  now: Date,
  force = false,
): RefreshJob[] {
  const years = projectYears(now);
  const jobs: RefreshJob[] = [];
  for (const hub of hubs) {
    if (!hub.inatPlaceId) continue;
    const age = hub.fetchedAtMs ? now.getTime() - hub.fetchedAtMs : Infinity;
    if (!force && age < MIN_REFRESH_INTERVAL_MS) continue;
    jobs.push({ hubId: hub.hubId, placeId: hub.inatPlaceId, years });
  }
  return jobs;
}

/** What a refresh run reports. */
export interface RefreshCountsResult {
  hubsRefreshed: number;
  hubsSkipped: number;
  hubsFailed: number;
  /** Hub ids that failed, with the reason, for the admin panel. */
  failures: Array<{ hubId: string; error: string }>;
  requests: number;
}

/** Injected so tests need no network. */
export interface CountDeps {
  fetchCounts?: (placeId: number, year?: string) => Promise<HubCounts>;
}

/**
 * Refresh every hub's iNaturalist figures onto its `hubStats` doc.
 *
 * Writes under an `inat` key with `merge: true`, so the figures sit beside
 * the attribution-derived totals rather than replacing them; the page shows
 * ours only as a fallback when this block is missing.
 *
 * One hub failing is logged and skipped. A single bad place id must not cost
 * every other hub its refresh.
 *
 * @param {FirebaseFirestore.Firestore} db - Firestore instance
 * @param {object} [opts] - options
 * @param {boolean} [opts.force] - ignore the age gate
 * @param {CountDeps} [deps] - test seam for the iNat calls
 * @return {Promise<RefreshCountsResult>} what happened
 */
export async function refreshHubInatCounts(
  db: FirebaseFirestore.Firestore,
  opts: { force?: boolean } = {},
  deps: CountDeps = {},
): Promise<RefreshCountsResult> {
  const fetchCounts = deps.fetchCounts ?? fetchHubCounts;
  const now = new Date();

  const [hubsSnap, statsSnap] = await Promise.all([
    db.collection("hubs").get(),
    db.collection(HUB_STATS_COLLECTION).get(),
  ]);

  const fetchedAt = new Map<string, number | null>();
  statsSnap.forEach((doc) => {
    const stamp = doc.data().inat?.fetchedAt as FirebaseFirestore.Timestamp | undefined;
    fetchedAt.set(doc.id, stamp?.toMillis?.() ?? null);
  });

  const candidates: RefreshCandidate[] = hubsSnap.docs.map((d) => ({
    hubId: d.id,
    inatPlaceId: toPlaceId(d.data().inatPlaceId),
    fetchedAtMs: fetchedAt.get(d.id) ?? null,
  }));

  const jobs = planCountRefresh(candidates, now, opts.force);
  const result: RefreshCountsResult = {
    hubsRefreshed: 0,
    hubsSkipped: candidates.length - jobs.length,
    hubsFailed: 0,
    failures: [],
    requests: 0,
  };

  for (const job of jobs) {
    try {
      const totals = await fetchCounts(job.placeId);
      const byYear: Record<string, HubCounts> = {};
      for (const year of job.years) {
        byYear[year] = await fetchCounts(job.placeId, year);
      }
      result.requests += (job.years.length + 1) * REQUESTS_PER_PERIOD;

      await db.collection(HUB_STATS_COLLECTION).doc(job.hubId).set(
        {
          inat: {
            placeId: job.placeId,
            totals,
            byYear,
            fetchedAt: admin.firestore.FieldValue.serverTimestamp(),
          },
        },
        { merge: true },
      );
      result.hubsRefreshed++;
    } catch (err) {
      // Most likely a 422 from a place id that does not exist on iNat, which
      // is a configuration problem for one hub, not a reason to abandon the
      // rest of the run.
      const message = err instanceof Error ? err.message : String(err);
      logger.warn("[hubInatCounts] hub refresh failed", { hubId: job.hubId, message });
      result.hubsFailed++;
      result.failures.push({ hubId: job.hubId, error: message });
    }
  }

  return result;
}

/**
 * Read a hub's place id, tolerating a hand-typed string.
 *
 * Duplicated from hubStats.ts rather than imported: that module owns
 * attribution and pulls in the umbrella fetch with it, and this one should
 * stay loadable on its own. Both are four lines and both are tested.
 *
 * @param {unknown} value - the stored field
 * @return {number | undefined} the place id, or undefined when unusable
 */
function toPlaceId(value: unknown): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

/**
 * Hourly refresh of every hub's iNaturalist figures.
 *
 * Hourly because the figures move whenever someone adds an identification,
 * and a hub page showing yesterday's species count would reopen the very gap
 * this story closes. Ten hubs across four periods is ~160 requests, which is
 * most of three minutes against the client's 60/minute token bucket — hence
 * the 540s timeout rather than the 300s this began with. Past roughly
 * eighteen hubs the bucket alone would outlast even that, and the per-hub
 * loop will want batching.
 */
export const refreshHubCountsScheduled = onSchedule(
  {
    schedule: "0 * * * *",
    timeZone: "UTC",
    region: "europe-west2",
    timeoutSeconds: 540,
    memory: "512MiB",
  },
  async (): Promise<void> => {
    const result = await refreshHubInatCounts(admin.firestore());
    logger.info("[hubInatCounts] scheduled refresh complete", { ...result });
  },
);

/**
 * Admin-triggered refresh, so a deploy or a new hub's place id can be proved
 * straight away instead of waiting for the hour.
 *
 * Same admin gate as rebuildHubStats: an `admins/{uid}` doc must exist. The
 * client check only hides UI; this is the real boundary.
 */
export const refreshHubCounts = onCall(
  {
    region: "europe-west2",
    timeoutSeconds: 540,
    memory: "512MiB",
  },
  async (request: CallableRequest<{ force?: boolean } | undefined>) => {
    if (!request.auth) {
      throw new HttpsError("failed-precondition", "Authentication required");
    }
    const db = admin.firestore();
    const uid = request.auth.uid;
    const adminSnap = await db.doc(`admins/${uid}`).get();
    if (!adminSnap.exists) {
      logger.warn("[refreshHubCounts] non-admin attempt", { uid });
      throw new HttpsError("permission-denied", "Admin access required");
    }

    // Forced by default: an admin pressing the button means "now", not
    // "unless you did it recently".
    const force = request.data?.force !== false;
    logger.info("[refreshHubCounts] starting", { uid, force });
    const result = await refreshHubInatCounts(db, { force });
    logger.info("[refreshHubCounts] complete", { uid, ...result });
    return result;
  },
);
