// functions/src/hubStats.ts

import { CallableRequest, HttpsError, onCall } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import * as admin from "firebase-admin";
import { inatFetch } from "./services/inat-client";
import { fetchPlaceNames, parseEventMeta } from "./events";

const INAT_API = "https://api.inaturalist.org/v1";
const UMBRELLA_PROJECT_ID = 220230;

const EVENT_HUBS_COLLECTION = "eventHubs";
const HUB_STATS_COLLECTION = "hubStats";

/** How an event's hub was decided. Kept so the guesses stay auditable. */
type HubSource = "manual" | "declared" | "placeId" | "slug" | "participants";

interface HubDoc {
  id: string;
  name: string;
  inatPlaceId?: number;
  /**
   * Optional extra names for slug matching, e.g. `['Falmouth']` on the Castle
   * Beach hub. Hub places are beach-named ("Castle Beach Big Rock Pool
   * Challenge Hub") but event slugs use the town ("brpc-falmouth-oct-2025"),
   * so without aliases the fallback recovers almost nothing — measured
   * 2026-09-10: 4 of 84 unattributed events. Adding a couple of aliases per
   * hub is a far smaller job than hand-writing eventHubs overrides.
   */
  aliases?: string[];
}

interface UmbrellaEvent {
  slug: string;
  title: string;
  placeId?: number;
  /** Hub doc id declared in the project's [rockpool] block (`hub: cornwall`). */
  declaredHub?: string;
  /** ISO date of the observation window start (iNat d1), for year bucketing. */
  startsAt?: string;
}

/** Per-hub accumulator, before it is written out. */
interface HubAccumulator {
  events: number;
  observations: number;
  score: number;
  participants: Set<string>;
  /**
   * Distinct taxa. A Set, not a count: the same species recorded at three of
   * a hub's events is ONE species for the hub. Summing per-event species
   * counts would silently inflate every hub.
   */
  species: Set<number>;
  /**
   * Per-taxon totals. `score` is the PER-OBSERVATION rarity value, not a
   * running total — see TaxonAggregate in scoring/types.ts: "Points awarded —
   * the per-obs value, identical for every count." That is what makes the
   * highest-scoring taxon the RAREST one rather than simply the commonest.
   */
  speciesCounts: Map<
    number,
    { commonName: string; count: number; score: number; imageUrl: string | null }
  >;
}

/**
 * Normalise a name or slug for token comparison: lowercase, split on anything
 * that is not a letter or digit. "Beadnell Haven Big Rock Pool Challenge Hub"
 * and "brpc-pilot-beadnell-august-2025" both become comparable token lists.
 *
 * @param {string} value - raw name, title or slug
 * @return {string[]} lowercase alphanumeric tokens
 */
function tokenise(value: string): string[] {
  return value.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 0);
}

/**
 * Tokens that carry no location information and so must never drive a match.
 * Measured against the live umbrella on 2026-09-10: every hub place is named
 * "<Place> Big Rock Pool Challenge Hub", and event slugs are prefixed
 * "brpc-", "private-event-" or "trpp-". Without this list, "brpc" alone would
 * match every hub against every event.
 */
const MATCH_STOPWORDS = new Set([
  "big", "rock", "pool", "challenge", "hub", "bioblitz", "brpc", "trpp",
  "private", "event", "events", "beach", "bay", "coast", "the", "and",
  "project", "national", "pilot", "testing", "test", "day", "gb", "uk",
]);

/**
 * Shortest token that may carry a location on its own.
 *
 * Four-letter tokens are where false positives live: "east" from "East Sands"
 * matches "east-beach-hopeman", which is a different place entirely. Five
 * still admits "menai", "sands" and "kilve", which are distinctive.
 */
const MIN_MATCH_TOKEN = 5;

/**
 * Distinctive location tokens for a hub, from its name and any aliases.
 *
 * @param {HubDoc} hub - the hub
 * @return {string[]} tokens usable for matching
 */
function matchTokens(hub: HubDoc): string[] {
  const names = [hub.name, ...(hub.aliases ?? [])];
  const tokens = names.flatMap(tokenise)
    .filter((t) => t.length >= MIN_MATCH_TOKEN && !MATCH_STOPWORDS.has(t));
  return [...new Set(tokens)];
}

/**
 * Thresholds for inferring an event's hub from who recorded at it.
 *
 * The premise: most people at an event are locals, a minority are visitors,
 * so the modal home hub of its recorders is usually the host. That premise is
 * sound for a hub's regular monthly events and WRONG for national events and
 * festivals, which draw from everywhere. These three gates exist to catch the
 * second case, and the dry run's backtest is how their values get checked
 * against reality rather than assumed.
 */

/**
 * Below this many recorders WITH a declared home hub, the modal hub is noise:
 * two people from Falmouth is not evidence about a venue.
 */
const MIN_HUB_DECLARING_PARTICIPANTS = 4;

/** The leader must hold an outright majority of those who declared a hub. */
const MIN_PARTICIPANT_SHARE = 0.5;

/**
 * ...and must beat the runner-up by this margin. A genuinely local event is
 * lopsided (80/10); a national one is spread (35/25/20), and the spread is
 * the signal that no single hub hosted it. The margin catches events the bare
 * majority test would wave through.
 */
const MIN_PARTICIPANT_MARGIN = 0.25;

/**
 * Events that do not count toward any hub: the national bioblitzes and the
 * community festivals.
 *
 * WHY EXCLUDED rather than attributed. A hub that created its own child
 * project for the national bioblitz ("National BioBlitz event Shore Road
 * Whitley Lake") banks those records; a hub whose members took part but
 * logged into the shared `brpc-national-bioblitz-2026` project banks
 * nothing. The difference is administrative behaviour, not activity, and the
 * hubs page ranks hubs against each other — so it would show as a lead one
 * hub did not earn.
 *
 * Measured 2026-09-10 against live iNat counts:
 *
 *     brpc-national-bioblitz-2026        3801 obs   counts toward no hub
 *     brpc-national-bioblitz-2025        2365 obs   counts toward no hub
 *     community-bioblitz-festival         619 obs   counts toward no hub
 *     community-bioblitz-festival-2026    586 obs   counts toward no hub
 *     cbf-night / cbf-daytime             354 obs   counts toward no hub
 *     ...Shore Road Whitley Lake          162 obs   WOULD count (NE hub)
 *     ...Baiter, Poole Harbour            116 obs   WOULD count
 *
 * So 6,166 records already count toward nobody and 278 would count toward
 * two hubs. Excluding the last two costs little and makes the treatment
 * uniform: the national bioblitz contributes to no hub, full stop.
 *
 * The attribution is still RESOLVED and stored — we know Whitley Lake is the
 * North East hub's — it is just flagged `excludedFromStats` so the rollup
 * skips it. Keeping the knowledge separate from the policy means reversing
 * the policy later is a one-line change, and the page can distinguish
 * "not assigned to a hub" from "deliberately not counted".
 */
const MULTI_HUB_NAME = /\bnational\b|\bfestival\b|\bcbf\b/i;

/**
 * Whether an event is national/festival-wide and so excluded from hub stats.
 *
 * @param {UmbrellaEvent} event - the event
 * @return {boolean} true when it must not count toward any hub
 */
export function looksMultiHub(event: UmbrellaEvent): boolean {
  return MULTI_HUB_NAME.test(event.slug) || MULTI_HUB_NAME.test(event.title);
}

/** What the participant tally says, kept whole so the dry run can show it. */
interface ParticipantVerdict {
  /** Modal hub, or null when nobody who recorded declared a hub. */
  hubId: string | null;
  /** Recorders at this event whose member doc names a hub. */
  declaring: number;
  /** The modal hub's share of `declaring`, 0-1. */
  share: number;
  /** Lead over the runner-up, 0-1. 1 when there is no runner-up. */
  margin: number;
  /** Whether it clears all three gates. */
  confident: boolean;
}

/**
 * Infer an event's hub from the home hubs of the people who recorded at it.
 *
 * Note this does NOT change what a hub's stats mean. The story fixed that a
 * hub's figures are the activity that happened AT it, visitors included; this
 * only uses members' home hubs as evidence about WHERE an event was, which is
 * a different question answered with the same field.
 *
 * @param {Map<string, number>} tally - recorder counts keyed by home hub id
 * @return {ParticipantVerdict} the modal hub and how strongly it is held
 */
export function inferHubFromParticipants(tally: Map<string, number>): ParticipantVerdict {
  const ranked = [...tally.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const declaring = ranked.reduce((sum, [, n]) => sum + n, 0);

  if (declaring === 0) {
    return { hubId: null, declaring: 0, share: 0, margin: 0, confident: false };
  }

  const [leaderId, leaderCount] = ranked[0];
  const runnerUp = ranked[1]?.[1] ?? 0;
  const share = leaderCount / declaring;
  const margin = (leaderCount - runnerUp) / declaring;

  return {
    hubId: leaderId,
    declaring,
    share,
    margin,
    confident:
      declaring >= MIN_HUB_DECLARING_PARTICIPANTS &&
      share >= MIN_PARTICIPANT_SHARE &&
      margin >= MIN_PARTICIPANT_MARGIN,
  };
}

/**
 * Decide which hub an event belongs to.
 *
 * Three passes, because measurement against the live umbrella on 2026-09-10
 * found 219 events, 158 with an iNat place_id and NONE declaring a hub:
 *
 *   1. A `hub:` in the project's [rockpool] block. Unused today, but it is an
 *      admin's explicit statement, so it must win over anything inferred —
 *      and it is how a mis-attributed event gets corrected from iNat.
 *   2. place_id -> hubs/{id}.inatPlaceId. Mirrors findHubByPlaceId in
 *      onEventJoin.ts, and is the reliable automatic route. Note that having
 *      a place_id is NOT the same as resolving: of the 21 distinct place ids
 *      in the umbrella, 10 are named "<Place> Big Rock Pool Challenge Hub"
 *      and cover ~135 events, while the rest are ordinary iNat places
 *      (Cornwall, Falmouth Coast, United Kingdom) that no hub will claim.
 *      Those fall through to pass 3 rather than being treated as resolved.
 *   3. Distinctive tokens of the hub's name or `aliases` appearing in the
 *      event slug or title. Events with no place_id are named for their
 *      location ("brpc-ovingdean-july-2025", "brpc-falmouth-oct-2025"), but
 *      in the SHORT form, so a whole-name containment test fails on almost
 *      all of them — hence tokens rather than the full name. Even so,
 *      measured 2026-09-10 this pass alone recovers only 4 of 84, because
 *      the town in the slug is not the beach in the hub name. `aliases` on
 *      the hub doc is what closes that gap; run the dry run to see what is
 *      still missing and add aliases until the list is short enough to
 *      finish by hand.
 *
 *   4. The modal home hub of the people who recorded at the event, when it
 *      is held strongly enough (see inferHubFromParticipants) AND the event's
 *      name does not mark it as national or festival-wide (see
 *      MULTI_HUB_NAME). Last, because
 *      it is the only route that is statistical rather than referential —
 *      the other three point at a hub, this one votes for one. The dry run
 *      backtests it against the place_id attributions so the agreement rate
 *      is a measured number rather than an assumption.
 *
 * Returns null when nothing matches, and also when two hubs match equally
 * well: a coin-flip between hubs is worse than an honest gap, because the
 * gap is counted and shown on the page while a wrong guess is invisible.
 *
 * @param {UmbrellaEvent} event - event to attribute
 * @param {HubDoc[]} hubs - all hub docs
 * @param {ParticipantVerdict} [participants] - who recorded at the event
 * @return {{hubId: string, source: HubSource} | null} the resolved hub, or null
 */
export function resolveHubForEvent(
  event: UmbrellaEvent,
  hubs: HubDoc[],
  participants?: ParticipantVerdict,
): { hubId: string; source: HubSource } | null {
  if (event.declaredHub && hubs.some((h) => h.id === event.declaredHub)) {
    return { hubId: event.declaredHub, source: "declared" };
  }

  if (event.placeId) {
    const byPlace = hubs.find((h) => h.inatPlaceId === event.placeId);
    if (byPlace) return { hubId: byPlace.id, source: "placeId" };
  }

  const haystack = new Set([...tokenise(event.slug), ...tokenise(event.title)]);
  let best: { hubId: string; hits: number } | null = null;
  let tied = false;

  for (const hub of hubs) {
    const hits = matchTokens(hub).filter((t) => haystack.has(t)).length;
    if (hits === 0) continue;
    if (!best || hits > best.hits) {
      best = { hubId: hub.id, hits };
      tied = false;
    } else if (hits === best.hits) {
      tied = true;
    }
  }

  if (best && !tied) return { hubId: best.hubId, source: "slug" };

  // Still guarded here as well as at the exclusion above: if the exclusion
  // policy is ever relaxed, a national event must STILL not be claimed by
  // whichever hub happened to send the most people.
  if (participants?.confident && participants.hubId &&
      !looksMultiHub(event) &&
      hubs.some((h) => h.id === participants.hubId)) {
    return { hubId: participants.hubId, source: "participants" };
  }

  return null;
}

/**
 * Pull every child project of the umbrella, with the fields hub attribution
 * needs. Deliberately re-fetches rather than reusing syncObservations'
 * `fetchRecentEvents`, which drops `place_id` and the title.
 * @return {Promise<UmbrellaEvent[]>} every child event in the umbrella
 */
async function fetchUmbrellaEvents(): Promise<UmbrellaEvent[]> {
  const url = `${INAT_API}/projects/${UMBRELLA_PROJECT_ID}?rule_details=true`;
  const { res } = await inatFetch(url);
  if (!res.ok) {
    throw new HttpsError("unavailable", `iNat HTTP ${res.status} fetching umbrella`);
  }
  const payload = await res.json() as {
    results?: Array<{
      project_observation_rules?: Array<{
        operator: string;
        project?: {
          slug: string;
          title: string;
          place_id?: number;
          description?: string;
          rule_preferences?: Array<{ field: string; value: string | number | boolean }>;
        };
      }>;
    }>;
  };

  const rules = payload.results?.[0]?.project_observation_rules ?? [];
  const events: UmbrellaEvent[] = [];
  for (const rule of rules) {
    const p = rule.project;
    if (rule.operator !== "in_project?" || !p) continue;
    const d1 = p.rule_preferences?.find((r) => r.field === "d1")?.value;
    events.push({
      slug: p.slug,
      title: p.title,
      placeId: p.place_id,
      declaredHub: parseEventMeta(p.description || undefined).meta.hub,
      startsAt: typeof d1 === "string" ? d1 : undefined,
    });
  }
  return events;
}

/**
 * An empty accumulator.
 * @return {HubAccumulator} a zeroed accumulator
 */
function blankAccumulator(): HubAccumulator {
  return {
    events: 0,
    observations: 0,
    score: 0,
    participants: new Set<string>(),
    species: new Set<number>(),
    speciesCounts: new Map(),
  };
}

/**
 * Fold one `userStats` document into an accumulator.
 * @param {HubAccumulator} acc - accumulator to update
 * @param {FirebaseFirestore.DocumentData} d - userStats document data
 */
function addUserStats(acc: HubAccumulator, d: FirebaseFirestore.DocumentData): void {
  acc.observations += (d.observationCount as number) ?? 0;
  // Verified score where present, otherwise the potential score — the same
  // precedence the league table uses.
  acc.score += (d.actualScore as number) || (d.potentialScore as number) || 0;
  if (typeof d.userId === "string") acc.participants.add(d.userId);
}

/**
 * Fold one `taxonomyStats` document into an accumulator.
 * @param {HubAccumulator} acc - accumulator to update
 * @param {FirebaseFirestore.DocumentData} d - taxonomyStats document data
 */
function addTaxonomyStats(acc: HubAccumulator, d: FirebaseFirestore.DocumentData): void {
  const taxonId = d.taxonId as number;
  if (typeof taxonId !== "number") return;
  acc.species.add(taxonId);
  const prev = acc.speciesCounts.get(taxonId);
  acc.speciesCounts.set(taxonId, {
    commonName: (d.commonName as string) ?? prev?.commonName ?? "",
    count: (prev?.count ?? 0) + ((d.count as number) ?? 0),
    // Max, not sum: the same taxon should carry the same per-obs score at
    // every event, but taking the max means a stale row from before a
    // dataset change cannot drag a species' rarity down.
    score: Math.max(prev?.score ?? 0, (d.score as number) ?? 0),
    // First non-empty wins. Some events carry a taxon with no photo; keeping
    // an image already found means one photoless event cannot blank a
    // species that has a perfectly good picture elsewhere.
    imageUrl: prev?.imageUrl ?? (d.imageUrl as string) ?? null,
  });
}

/**
 * Reduce an accumulator to the stored totals shape.
 * @param {HubAccumulator} acc - accumulator to reduce
 * @return {object} plain totals
 */
function serialiseTotals(acc: HubAccumulator) {
  const entries = [...acc.speciesCounts.entries()];

  // The most-recorded species. Tie-break on taxon id so a rebuild is
  // byte-identical run to run, which is what makes the idempotency check
  // meaningful.
  const top = entries
    .sort((a, b) => b[1].count - a[1].count || a[0] - b[0])[0];

  // The rarest. Highest per-observation score wins; where scores tie, the
  // one seen LESS often is the better story, so count ascends.
  const rarest = entries
    .sort((a, b) => b[1].score - a[1].score || a[1].count - b[1].count || a[0] - b[0])[0];

  return {
    events: acc.events,
    observations: acc.observations,
    // The Set is what makes this correct: the same species recorded at three
    // of a hub's events is ONE species for the hub, so distinct taxa are
    // unioned here rather than per-event counts being summed.
    species: acc.species.size,
    participants: acc.participants.size,
    score: acc.score,
    // Highlights live INSIDE each period's bundle, not at the doc root, so
    // that selecting 2025 on the page changes the species shown along with
    // the numbers. A root-level all-time species beside period-filtered
    // totals would quietly contradict them.
    topSpecies: top ?
      {
        taxonId: top[0],
        commonName: top[1].commonName,
        count: top[1].count,
        imageUrl: top[1].imageUrl,
      } :
      null,
    rarestSpecies: rarest ?
      {
        taxonId: rarest[0],
        commonName: rarest[1].commonName,
        score: rarest[1].score,
        imageUrl: rarest[1].imageUrl,
      } :
      null,
  };
}

/**
 * Build the `hubStats/{hubId}` document body for one hub.
 *
 * `unattributedEvents` is deliberately NOT set here — it is a whole-corpus
 * figure that only a full rebuild knows, so incremental refreshes merge and
 * leave the existing value alone.
 *
 * @param {HubDoc} hub - the hub being written
 * @param {HubAccumulator} totals - all-time accumulator
 * @param {Map<string, HubAccumulator>} [years] - per-year accumulators
 * @return {object} document body, without unattributedEvents
 */
function buildHubPayload(
  hub: HubDoc,
  totals: HubAccumulator,
  years?: Map<string, HubAccumulator>,
) {
  const byYear: Record<string, ReturnType<typeof serialiseTotals>> = {};
  for (const [year, acc] of years ?? []) byYear[year] = serialiseTotals(acc);

  return {
    hubId: hub.id,
    hubName: hub.name,
    totals: serialiseTotals(totals),
    byYear,
    // No root-level species list: each period's bundle carries its own
    // highlights, so a second all-time copy here could only drift out of
    // step with them.
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };
}

/**
 * Fetch every doc in `collection` whose `eventId` is one of `slugs`.
 * Firestore caps `in` at 30 values, so this chunks and flattens.
 *
 * @param {FirebaseFirestore.Firestore} db - Firestore instance
 * @param {string} collection - collection to query
 * @param {string[]} slugs - event slugs to match
 * @return {Promise<FirebaseFirestore.DocumentData[]>} matching document data
 */
async function fetchStatsForEvents(
  db: FirebaseFirestore.Firestore,
  collection: string,
  slugs: string[],
): Promise<FirebaseFirestore.DocumentData[]> {
  const CHUNK = 30;
  const chunks: string[][] = [];
  for (let i = 0; i < slugs.length; i += CHUNK) chunks.push(slugs.slice(i, i + CHUNK));

  const results = await Promise.all(
    chunks.map((chunk) => db.collection(collection).where("eventId", "in", chunk).get()),
  );
  return results.flatMap((snap) => snap.docs.map((d) => d.data()));
}

/**
 * Refresh a single hub's stats after one of its events re-syncs.
 *
 * Called at the end of syncSingleEvent so the hubs page stays live during an
 * event without waiting for a full rebuild. Scoped to the affected hub, and
 * a no-op when the event has no attribution yet — a full rebuild is what
 * creates those.
 *
 * The whole hub is recomputed rather than a delta applied, because the
 * species figure is a distinct-taxa union and cannot be adjusted
 * incrementally. A hub has tens of events, so this is two chunked queries.
 *
 * Never throws: a stats rollup failing must not fail the sync that triggered
 * it.
 *
 * @param {FirebaseFirestore.Firestore} db - Firestore instance
 * @param {string} eventSlug - the event that just re-synced
 * @return {Promise<void>} resolves when the refresh is done or skipped
 */
export async function refreshHubStatsForEvent(
  db: FirebaseFirestore.Firestore,
  eventSlug: string,
): Promise<void> {
  try {
    const attribution = await db.collection(EVENT_HUBS_COLLECTION).doc(eventSlug).get();
    const hubId = attribution.data()?.hubId as string | undefined;
    if (!hubId) return;
    // A national event may carry a hubId for the record while counting
    // toward nobody; syncing it must not pull it into that hub's totals.
    if (attribution.data()?.excludedFromStats === true) return;

    const [hubSnap, siblings] = await Promise.all([
      db.collection("hubs").doc(hubId).get(),
      db.collection(EVENT_HUBS_COLLECTION).where("hubId", "==", hubId).get(),
    ]);
    if (!hubSnap.exists) return;

    const eventYear = new Map<string, string | undefined>();
    siblings.forEach((doc) => {
      if (doc.data().excludedFromStats === true) return;
      eventYear.set(doc.id, (doc.data().year as string | null) ?? undefined);
    });
    const slugs = [...eventYear.keys()];
    if (slugs.length === 0) return;

    const [userStats, taxonomyStats] = await Promise.all([
      fetchStatsForEvents(db, "userStats", slugs),
      fetchStatsForEvents(db, "taxonomyStats", slugs),
    ]);

    const totals = blankAccumulator();
    const years = new Map<string, HubAccumulator>();
    const accFor = (slug: string): HubAccumulator[] => {
      const year = eventYear.get(slug);
      if (!year) return [totals];
      let yearAcc = years.get(year);
      if (!yearAcc) {
        yearAcc = blankAccumulator();
        years.set(year, yearAcc);
      }
      return [totals, yearAcc];
    };

    for (const slug of slugs) {
      for (const acc of accFor(slug)) acc.events++;
    }
    for (const d of userStats) {
      for (const acc of accFor(d.eventId as string)) addUserStats(acc, d);
    }
    for (const d of taxonomyStats) {
      for (const acc of accFor(d.eventId as string)) addTaxonomyStats(acc, d);
    }

    const hub: HubDoc = { id: hubId, name: (hubSnap.data()?.name as string) ?? hubId };
    // merge:true so the whole-corpus `unattributedEvents` written by the last
    // full rebuild survives.
    await db.collection(HUB_STATS_COLLECTION).doc(hubId).set(
      buildHubPayload(hub, totals, years),
      { merge: true },
    );
    logger.info("[hubStats] refreshed hub after event sync", { hubId, eventSlug });
  } catch (err) {
    logger.warn("[hubStats] refresh after sync failed", { eventSlug, err });
  }
}

/**
 * Rebuild every hub's stats from scratch.
 *
 * Aggregates the per-event stats that already exist (`userStats`,
 * `taxonomyStats`) rather than re-reading observations — those collections
 * are already the expensive work, done once per sync.
 *
 * Reads each stats collection ONCE and groups in memory instead of querying
 * per event. With ~219 events that is a few thousand small reads in a single
 * pass, rather than several hundred round trips.
 *
 * Idempotent: safe to run repeatedly, and existing manual attributions are
 * preserved.
 *
 * In `dryRun` mode it resolves and reports but writes nothing. Attribution is
 * partly inferred from event slugs, so being able to READ the mapping before
 * committing to it is the difference between a checkable backfill and a
 * guess — run it dry first, read `attribution` and `unattributed`, then run
 * it for real.
 *
 * @param {FirebaseFirestore.Firestore} db - Firestore instance
 * @param {object} [opts] - options
 * @param {boolean} [opts.dryRun] - resolve and report without writing
 * @return {Promise<object>} summary counts, plus the full mapping
 */
export async function rebuildAllHubStats(
  db: FirebaseFirestore.Firestore,
  opts: { dryRun?: boolean } = {},
): Promise<{
  dryRun: boolean;
  hubs: number;
  eventsAttributed: number;
  eventsUnattributed: number;
  /** National/festival events deliberately not counted toward any hub. */
  eventsExcluded: number;
  excluded: string[];
  /**
   * iNat places held by events that no hub claimed, worst first. Populated on
   * a dry run only. Copy `placeId` onto the matching `hubs/{id}.inatPlaceId`
   * to convert `events` of these from guesswork into a firm attribution.
   */
  unclaimedPlaces: Array<{ placeId: number; name: string; events: number }>;
  bySource: Record<string, number>;
  attribution: Array<{ slug: string; hubId: string; source: HubSource }>;
  unattributed: string[];
  participantCheck: {
    /** Events a referential route decided AND the participant vote was confident about. */
    testable: number;
    agreed: number;
    /** Agreement rate 0-1, or null when nothing was testable. */
    agreementRate: number | null;
    disagreements: Array<{
      slug: string; resolvedHubId: string; resolvedSource: HubSource;
      participantHubId: string; share: number; declaring: number;
    }>;
    attributedByParticipants: Array<{
      slug: string; hubId: string; share: number; margin: number; declaring: number;
    }>;
    /** Confident votes discarded because the event name says national/festival. */
    multiHubSuppressed: Array<{ slug: string; wouldHaveBeen: string; share: number }>;
  };
}> {
  // Everything up front: attribution now depends on userStats (to see who
  // recorded at each event) and on members (to see where they are from), so
  // the stats reads can no longer wait until after attribution.
  const [hubsSnap, events, existingAttribution, membersSnap, userStatsSnap, taxonomyStatsSnap] =
    await Promise.all([
      db.collection("hubs").get(),
      fetchUmbrellaEvents(),
      db.collection(EVENT_HUBS_COLLECTION).get(),
      db.collection("members").get(),
      db.collection("userStats").get(),
      db.collection("taxonomyStats").get(),
    ]);

  const hubs: HubDoc[] = hubsSnap.docs.map((d) => ({
    id: d.id,
    name: (d.data().name as string) ?? d.id,
    inatPlaceId: d.data().inatPlaceId as number | undefined,
  }));

  // A manual attribution is a human decision and always wins over anything
  // we can infer.
  const manual = new Map<string, string>();
  existingAttribution.forEach((doc) => {
    const data = doc.data();
    if (data.source === "manual" && typeof data.hubId === "string") {
      manual.set(doc.id, data.hubId);
    }
  });

  const hubIds = new Set(hubs.map((h) => h.id));

  // Home hub per member. `members/{uid}.hub` is a required registration field
  // holding a hubs/{id} doc id, and userStats.userId is that same uid, so the
  // join is direct. Values pointing at hubs that no longer exist are dropped
  // rather than tallied for a hub we cannot name.
  const memberHub = new Map<string, string>();
  membersSnap.forEach((doc) => {
    const hub = doc.data().hub as string | undefined;
    if (hub && hubIds.has(hub)) memberHub.set(doc.id, hub);
  });

  // Recorders per event, tallied by their home hub. Counts PEOPLE, not
  // observations: one prolific visitor must not outvote four locals.
  const participantTally = new Map<string, Map<string, number>>();
  userStatsSnap.forEach((doc) => {
    const d = doc.data();
    const eventId = d.eventId as string;
    const hub = memberHub.get(d.userId as string);
    if (!eventId || !hub) return;
    let tally = participantTally.get(eventId);
    if (!tally) {
      tally = new Map();
      participantTally.set(eventId, tally);
    }
    tally.set(hub, (tally.get(hub) ?? 0) + 1);
  });

  const eventHub = new Map<string, string>();
  const eventYear = new Map<string, string>();
  const bySource: Record<string, number> = {
    manual: 0, declared: 0, placeId: 0, slug: 0, participants: 0,
  };
  const attribution: Array<{ slug: string; hubId: string; source: HubSource }> = [];
  const unattributedSlugs: string[] = [];

  const backtest = {
    total: 0,
    agreed: 0,
    disagreements: [] as Array<{
      slug: string; resolvedHubId: string; resolvedSource: HubSource;
      participantHubId: string; share: number; declaring: number;
    }>,
  };
  const participantAttributions: Array<{
    slug: string; hubId: string; share: number; margin: number; declaring: number;
  }> = [];
  // Events where a confident participant vote was thrown away because the
  // name marks them national/festival-wide. Reported so the rule is auditable
  // rather than silent — if a real local event turns up here, its name is
  // misleading and it wants a manual override.
  const multiHubSuppressed: Array<{ slug: string; wouldHaveBeen: string; share: number }> = [];
  // Place ids carried by events that did NOT resolve via place_id. This is
  // the worklist for populating hubs/*.inatPlaceId: the dry run reports each
  // one with its iNat name and how many events it would win, so "0 by
  // placeId" becomes a list of rows to fill in rather than a mystery.
  const unclaimedPlaceEvents = new Map<number, number>();
  // Deliberately not counted, as distinct from "could not be attributed".
  const excludedSlugs: string[] = [];

  const attributionBatch = db.batch();
  for (const event of events) {
    if (event.startsAt) {
      eventYear.set(event.slug, String(new Date(event.startsAt).getUTCFullYear()));
    }

    const verdict = inferHubFromParticipants(participantTally.get(event.slug) ?? new Map());
    const manualHub = manual.get(event.slug);
    const resolved = manualHub ?
      { hubId: manualHub, source: "manual" as HubSource } :
      resolveHubForEvent(event, hubs, verdict);

    // Backtest: where a referential route already decided the hub, check what
    // the participant majority WOULD have said. Agreement over that set is a
    // measured precision estimate for the participant route — the only honest
    // basis for trusting it on events nothing else can attribute.
    if (resolved && resolved.source !== "participants" && verdict.confident) {
      backtest.total++;
      if (verdict.hubId === resolved.hubId) {
        backtest.agreed++;
      } else {
        backtest.disagreements.push({
          slug: event.slug,
          resolvedHubId: resolved.hubId,
          resolvedSource: resolved.source,
          participantHubId: verdict.hubId ?? "",
          share: Math.round(verdict.share * 100) / 100,
          declaring: verdict.declaring,
        });
      }
    }

    if (!resolved && verdict.confident && verdict.hubId && looksMultiHub(event)) {
      multiHubSuppressed.push({
        slug: event.slug,
        wouldHaveBeen: verdict.hubId,
        share: Math.round(verdict.share * 100) / 100,
      });
    }

    if (event.placeId && resolved?.source !== "placeId") {
      unclaimedPlaceEvents.set(
        event.placeId,
        (unclaimedPlaceEvents.get(event.placeId) ?? 0) + 1,
      );
    }

    if (resolved?.source === "participants") {
      participantAttributions.push({
        slug: event.slug,
        hubId: resolved.hubId,
        share: Math.round(verdict.share * 100) / 100,
        margin: Math.round(verdict.margin * 100) / 100,
        declaring: verdict.declaring,
      });
    }

    // National and festival events are resolved and stored if we can work
    // out where they were, but never counted. See MULTI_HUB_NAME.
    const excluded = looksMultiHub(event);
    if (excluded) {
      excludedSlugs.push(event.slug);
      attributionBatch.set(
        db.collection(EVENT_HUBS_COLLECTION).doc(event.slug),
        {
          hubId: resolved?.hubId ?? null,
          source: resolved?.source ?? null,
          excludedFromStats: true,
          excludedReason: "national or festival event",
          year: eventYear.get(event.slug) ?? null,
          resolvedAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
      continue;
    }

    if (!resolved) {
      unattributedSlugs.push(event.slug);
      continue;
    }

    eventHub.set(event.slug, resolved.hubId);
    bySource[resolved.source]++;
    attribution.push({ slug: event.slug, hubId: resolved.hubId, source: resolved.source });
    attributionBatch.set(
      db.collection(EVENT_HUBS_COLLECTION).doc(event.slug),
      {
        hubId: resolved.hubId,
        source: resolved.source,
        // Stored so refreshHubStatsForEvent can bucket by year without
        // refetching the umbrella project on every sync tick.
        year: eventYear.get(event.slug) ?? null,
        // Explicit false, not omitted: these docs are written with merge, so
        // a renamed event that no longer looks national must have its old
        // exclusion cleared rather than inherited.
        excludedFromStats: false,
        excludedReason: null,
        resolvedAt: admin.firestore.FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  }
  if (!opts.dryRun) await attributionBatch.commit();

  const blank = blankAccumulator;

  // Totals and per-year buckets are accumulated side by side so the client
  // can filter by period from a single document.
  const totals = new Map<string, HubAccumulator>();
  const byYear = new Map<string, Map<string, HubAccumulator>>();

  const accFor = (hubId: string, year?: string): HubAccumulator[] => {
    let total = totals.get(hubId);
    if (!total) {
      total = blank();
      totals.set(hubId, total);
    }
    if (!year) return [total];

    let years = byYear.get(hubId);
    if (!years) {
      years = new Map();
      byYear.set(hubId, years);
    }
    let yearAcc = years.get(year);
    if (!yearAcc) {
      yearAcc = blank();
      years.set(year, yearAcc);
    }
    return [total, yearAcc];
  };

  for (const [slug, hubId] of eventHub) {
    for (const acc of accFor(hubId, eventYear.get(slug))) acc.events++;
  }

  userStatsSnap.forEach((doc) => {
    const d = doc.data();
    const hubId = eventHub.get(d.eventId as string);
    if (!hubId) return;
    for (const acc of accFor(hubId, eventYear.get(d.eventId as string))) {
      addUserStats(acc, d);
    }
  });

  taxonomyStatsSnap.forEach((doc) => {
    const d = doc.data();
    const hubId = eventHub.get(d.eventId as string);
    if (!hubId) return;
    for (const acc of accFor(hubId, eventYear.get(d.eventId as string))) {
      addTaxonomyStats(acc, d);
    }
  });

  const writeBatch = db.batch();
  for (const hub of hubs) {
    writeBatch.set(
      db.collection(HUB_STATS_COLLECTION).doc(hub.id),
      {
        ...buildHubPayload(hub, totals.get(hub.id) ?? blank(), byYear.get(hub.id)),
        // Surfaced on the page rather than hidden: attribution is partly
        // inferred, so partial totals must not look authoritative.
        unattributedEvents: unattributedSlugs.length,
        // Kept separate from the above: "we could not work out which hub" and
        // "this deliberately counts toward nobody" are different statements
        // and the page says so.
        excludedEvents: excludedSlugs.length,
      },
      { merge: true },
    );
  }
  if (!opts.dryRun) await writeBatch.commit();

  // Names only on a dry run: this is a setup aid, and a scheduled rebuild
  // should not make an extra iNat call for a field nobody reads.
  const placeNames = opts.dryRun ?
    await fetchPlaceNames([...unclaimedPlaceEvents.keys()]) :
    new Map<number, string>();
  const unclaimedPlaces = [...unclaimedPlaceEvents.entries()]
    .map(([placeId, events]) => ({
      placeId,
      name: placeNames.get(placeId) ?? "",
      events,
    }))
    .sort((a, b) => b.events - a.events || a.placeId - b.placeId);

  return {
    dryRun: !!opts.dryRun,
    hubs: hubs.length,
    eventsAttributed: eventHub.size,
    eventsUnattributed: unattributedSlugs.length,
    eventsExcluded: excludedSlugs.length,
    excluded: excludedSlugs.sort(),
    unclaimedPlaces,
    bySource,
    attribution: attribution.sort((a, b) => a.slug.localeCompare(b.slug)),
    unattributed: unattributedSlugs.sort(),
    participantCheck: {
      testable: backtest.total,
      agreed: backtest.agreed,
      agreementRate: backtest.total > 0 ?
        Math.round((backtest.agreed / backtest.total) * 100) / 100 :
        null,
      disagreements: backtest.disagreements.sort((a, b) => a.slug.localeCompare(b.slug)),
      attributedByParticipants: participantAttributions.sort((a, b) =>
        a.slug.localeCompare(b.slug)),
      multiHubSuppressed: multiHubSuppressed.sort((a, b) => a.slug.localeCompare(b.slug)),
    },
  };
}

/**
 * Admin-triggered rebuild of every hub's stats.
 *
 * Same admin gate as forceEventSync: an `admins/{uid}` doc must exist. The
 * client check only hides UI; this is the real boundary.
 *
 * Pass `{ dryRun: true }` to see the attribution it WOULD write without
 * writing it. Do that first on any new corpus.
 */
export const rebuildHubStats = onCall(
  {
    region: "europe-west2",
    timeoutSeconds: 540,
    memory: "1GiB",
  },
  async (request: CallableRequest<{ dryRun?: boolean } | undefined>) => {
    if (!request.auth) {
      throw new HttpsError("failed-precondition", "Authentication required");
    }

    const db = admin.firestore();
    const uid = request.auth.uid;
    const adminSnap = await db.doc(`admins/${uid}`).get();
    if (!adminSnap.exists) {
      logger.warn("[rebuildHubStats] non-admin attempt", { uid });
      throw new HttpsError("permission-denied", "Admin access required");
    }

    const dryRun = !!request.data?.dryRun;
    logger.info("[rebuildHubStats] starting", { uid, dryRun });
    const result = await rebuildAllHubStats(db, { dryRun });
    logger.info("[rebuildHubStats] complete", {
      uid,
      dryRun,
      hubs: result.hubs,
      eventsAttributed: result.eventsAttributed,
      eventsUnattributed: result.eventsUnattributed,
      eventsExcluded: result.eventsExcluded,
      bySource: result.bySource,
      participantAgreement: result.participantCheck.agreementRate,
      participantTestable: result.participantCheck.testable,
    });
    return result;
  },
);
