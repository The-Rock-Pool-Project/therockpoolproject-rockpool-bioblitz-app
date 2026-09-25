// functions/src/hubStats.ts

import { CallableRequest, HttpsError, onCall } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import * as admin from "firebase-admin";
import { inatFetch } from "./services/inat-client";
import { fetchPlaceNames } from "./events";

const INAT_API = "https://api.inaturalist.org/v1";
const UMBRELLA_PROJECT_ID = 220230;

const EVENT_HUBS_COLLECTION = "eventHubs";
const HUB_STATS_COLLECTION = "hubStats";

/** Firestore caps a batch at 500 operations; stay clear of the edge. */
const BATCH_LIMIT = 450;

export interface HubDoc {
  id: string;
  name: string;
  inatPlaceId?: number;
}

export interface UmbrellaEvent {
  slug: string;
  title: string;
  placeId?: number;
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
 * Why an event could not be attributed. Each has its own fix, which is why
 * the dry run reports them separately rather than as one list:
 *
 *   noPlace         the event's iNat project has no place — set one in iNat
 *   unclaimedPlace  no hub carries the place — add it to the hub, unless the
 *                   hub is a pilot, which deliberately has none (story 7.2,
 *                   decision 5)
 *   conflict        two hubs carry the same place — a config error
 */
export type UnattributedReason = "noPlace" | "unclaimedPlace" | "conflict";

export type Resolution =
  | { hubId: string }
  | { hubId: null; reason: UnattributedReason };

/**
 * Decide which hub an event belongs to.
 *
 * ONE RULE (story 7.2): an event belongs to a hub when its iNat project's
 * place is that hub's `inatPlaceId`. Nothing is inferred. An event with no
 * place, or a place no hub carries, counts toward no hub, and the fix is made
 * in iNat — there is no override here, so iNat stays the single source of
 * truth.
 *
 * National and festival events follow the same rule as any other. A hub leg
 * of the national that carries the hub's place counts for that hub.
 *
 * Story 7.1 had four more routes (a declared hub, a manual override, name
 * matching with aliases, and the modal home hub of the recorders), plus a
 * name-based national exclusion. All were removed on the client's direction;
 * see planning/story 7.2.md for the reasons.
 *
 * Two hubs carrying the same place is a config error and resolves to neither.
 * Picking one would be invisible on the page; a gap is counted and shown.
 *
 * @param {object} event - the event, of which only the place is read
 * @param {HubDoc[]} hubs - all hub docs
 * @return {Resolution} the hub, or why there is none
 */
export function resolveHubForEvent(
  event: Pick<UmbrellaEvent, "placeId">,
  hubs: HubDoc[],
): Resolution {
  if (!event.placeId) return { hubId: null, reason: "noPlace" };
  const claimants = hubs.filter((h) => h.inatPlaceId === event.placeId);
  if (claimants.length === 1) return { hubId: claimants[0].id };
  return {
    hubId: null,
    reason: claimants.length === 0 ? "unclaimedPlace" : "conflict",
  };
}

/**
 * Read a hub's place id, tolerating how it will actually be entered.
 *
 * `inatPlaceId` is set by hand in the Firebase console, where it is easy to
 * save "12345" as a string. A strict comparison against the numeric place id
 * from iNat would then never match, and the hub would silently get nothing.
 *
 * @param {unknown} value - the stored field
 * @return {number | undefined} the place id, or undefined when unusable
 */
export function toPlaceId(value: unknown): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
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
  // RESEARCH GRADE ONLY (story 7.3). This figure sits in a row beside
  // records, species and people that all come from iNat at research grade,
  // so it has to share the basis. Falling back to potentialScore, as this
  // did, put a points total on the page that exceeded what the records
  // figure beside it implied.
  acc.score += (d.actualScore as number) ?? 0;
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
        // Its per-observation rarity, so the page can show points on the
        // most-spotted species as well as the rarest. Commonest and rarest
        // then carry the same unit and can be read against each other.
        score: top[1].score,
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
 * A hub's totals and per-year buckets, ready to store. Pure, so the rebuild
 * planner can use it without touching Firestore.
 *
 * @param {HubAccumulator} totals - all-time accumulator
 * @param {Map<string, HubAccumulator>} [years] - per-year accumulators
 * @return {object} the stored totals and byYear
 */
function serialiseHub(totals: HubAccumulator, years?: Map<string, HubAccumulator>) {
  const byYear: Record<string, ReturnType<typeof serialiseTotals>> = {};
  for (const [year, acc] of years ?? []) byYear[year] = serialiseTotals(acc);
  // No root-level species list: each period's bundle carries its own
  // highlights, so a second all-time copy here could only drift out of step
  // with them.
  return { totals: serialiseTotals(totals), byYear };
}

/**
 * Build the `hubStats/{hubId}` document body for one hub.
 *
 * `unattributedEvents` is deliberately NOT set here — it is a whole-corpus
 * figure that only a full rebuild knows, so incremental refreshes merge and
 * leave the existing value alone.
 *
 * @param {HubDoc} hub - the hub being written
 * @param {object} stats - output of serialiseHub
 * @return {object} document body, without unattributedEvents
 */
function buildHubPayload(hub: HubDoc, stats: ReturnType<typeof serialiseHub>) {
  return {
    hubId: hub.id,
    hubName: hub.name,
    ...stats,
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

    const [hubSnap, siblings] = await Promise.all([
      db.collection("hubs").doc(hubId).get(),
      db.collection(EVENT_HUBS_COLLECTION).where("hubId", "==", hubId).get(),
    ]);
    if (!hubSnap.exists) return;

    const eventYear = new Map<string, string | undefined>();
    siblings.forEach((doc) => {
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
      buildHubPayload(hub, serialiseHub(totals, years)),
      { merge: true },
    );
    logger.info("[hubStats] refreshed hub after event sync", { hubId, eventSlug });
  } catch (err) {
    logger.warn("[hubStats] refresh after sync failed", { eventSlug, err });
  }
}

/** What a rebuild reports. The same shape for a dry run and a real one. */
export interface RebuildHubStatsResult {
  dryRun: boolean;
  hubs: number;
  eventsAttributed: number;
  eventsUnattributed: number;
  attribution: Array<{ slug: string; hubId: string }>;
  /** Unattributed event slugs, grouped by what fixes them. */
  unattributed: Record<UnattributedReason, string[]>;
  /**
   * Places carried by events that no hub claims, most events first. The
   * worklist for `hubs/{id}.inatPlaceId`. Names are fetched on a dry run only.
   */
  unclaimedPlaces: Array<{ placeId: number; name: string; events: number }>;
  /** Places claimed by more than one hub. Each is a config error to fix. */
  conflicts: Array<{ placeId: number; hubIds: string[]; events: number }>;
  /**
   * `eventHubs` docs that no longer match an attribution and are deleted (or
   * would be, on a dry run): events that lost their hub, or left the umbrella.
   */
  staleRemoved: number;
}

/** Everything a rebuild reads, already loaded. */
export interface HubRebuildInput {
  hubs: HubDoc[];
  events: UmbrellaEvent[];
  /** Slugs of the `eventHubs` docs that exist now. */
  existingEventHubIds: string[];
  userStats: FirebaseFirestore.DocumentData[];
  taxonomyStats: FirebaseFirestore.DocumentData[];
}

/** Everything a rebuild would write, and the report, before any I/O. */
export interface HubRebuildPlan {
  /** eventHubs docs to set whole. */
  eventHubs: Array<{ slug: string; hubId: string; year: string | null }>;
  /** eventHubs doc ids to delete. */
  deletes: string[];
  /** One entry per hub — including hubs with nothing, which read zero. */
  hubStats: Array<{ hub: HubDoc; stats: ReturnType<typeof serialiseHub> }>;
  unattributedEvents: number;
  /** The report, less the place names that only a dry run fetches. */
  report: Omit<RebuildHubStatsResult, "dryRun">;
}

/**
 * Decide everything a rebuild does, without touching Firestore or iNat.
 *
 * Kept pure so that every rule in story 7.2 — who is attributed, what is
 * deleted, which hubs read zero — is testable in the ordinary `npm test` run.
 * `rebuildAllHubStats` does the reads, calls this, and performs what it
 * returns.
 *
 * @param {HubRebuildInput} input - everything the rebuild reads
 * @return {HubRebuildPlan} the writes, deletes and report
 */
export function planHubRebuild(input: HubRebuildInput): HubRebuildPlan {
  const { hubs, events } = input;

  const eventHub = new Map<string, string>();
  const eventYear = new Map<string, string>();
  const unattributed: Record<UnattributedReason, string[]> = {
    noPlace: [], unclaimedPlace: [], conflict: [],
  };
  const unclaimedPlaceEvents = new Map<number, number>();
  const conflictPlaceEvents = new Map<number, number>();

  for (const event of events) {
    if (event.startsAt) {
      eventYear.set(event.slug, String(new Date(event.startsAt).getUTCFullYear()));
    }

    const resolved = resolveHubForEvent(event, hubs);
    if (resolved.hubId !== null) {
      eventHub.set(event.slug, resolved.hubId);
      continue;
    }

    unattributed[resolved.reason].push(event.slug);
    // placeId is always set for these two reasons; the guard is for the type.
    if (event.placeId && resolved.reason === "unclaimedPlace") {
      unclaimedPlaceEvents.set(event.placeId, (unclaimedPlaceEvents.get(event.placeId) ?? 0) + 1);
    }
    if (event.placeId && resolved.reason === "conflict") {
      conflictPlaceEvents.set(event.placeId, (conflictPlaceEvents.get(event.placeId) ?? 0) + 1);
    }
  }

  // Totals and per-year buckets are accumulated side by side so the client
  // can filter by period from a single document.
  const totals = new Map<string, HubAccumulator>();
  const byYear = new Map<string, Map<string, HubAccumulator>>();
  const accFor = (hubId: string, year?: string): HubAccumulator[] => {
    let total = totals.get(hubId);
    if (!total) {
      total = blankAccumulator();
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
      yearAcc = blankAccumulator();
      years.set(year, yearAcc);
    }
    return [total, yearAcc];
  };

  for (const [slug, hubId] of eventHub) {
    for (const acc of accFor(hubId, eventYear.get(slug))) acc.events++;
  }
  for (const d of input.userStats) {
    const hubId = eventHub.get(d.eventId as string);
    if (!hubId) continue;
    for (const acc of accFor(hubId, eventYear.get(d.eventId as string))) addUserStats(acc, d);
  }
  for (const d of input.taxonomyStats) {
    const hubId = eventHub.get(d.eventId as string);
    if (!hubId) continue;
    for (const acc of accFor(hubId, eventYear.get(d.eventId as string))) addTaxonomyStats(acc, d);
  }

  // Any existing attribution that is not in the new one: an event that lost
  // its hub, or one that has left the umbrella altogether.
  const deletes = input.existingEventHubIds.filter((slug) => !eventHub.has(slug)).sort();

  const eventsUnattributed =
    unattributed.noPlace.length + unattributed.unclaimedPlace.length +
    unattributed.conflict.length;

  return {
    eventHubs: [...eventHub.entries()]
      .map(([slug, hubId]) => ({ slug, hubId, year: eventYear.get(slug) ?? null }))
      .sort((a, b) => a.slug.localeCompare(b.slug)),
    deletes,
    hubStats: hubs.map((hub) => ({
      hub,
      stats: serialiseHub(totals.get(hub.id) ?? blankAccumulator(), byYear.get(hub.id)),
    })),
    unattributedEvents: eventsUnattributed,
    report: {
      hubs: hubs.length,
      eventsAttributed: eventHub.size,
      eventsUnattributed,
      attribution: [...eventHub.entries()]
        .map(([slug, hubId]) => ({ slug, hubId }))
        .sort((a, b) => a.slug.localeCompare(b.slug)),
      unattributed: {
        noPlace: unattributed.noPlace.sort(),
        unclaimedPlace: unattributed.unclaimedPlace.sort(),
        conflict: unattributed.conflict.sort(),
      },
      unclaimedPlaces: [...unclaimedPlaceEvents.entries()]
        .map(([placeId, n]) => ({ placeId, name: "", events: n }))
        .sort((a, b) => b.events - a.events || a.placeId - b.placeId),
      conflicts: [...conflictPlaceEvents.entries()]
        .map(([placeId, n]) => ({
          placeId,
          hubIds: hubs.filter((h) => h.inatPlaceId === placeId).map((h) => h.id).sort(),
          events: n,
        }))
        .sort((a, b) => a.placeId - b.placeId),
      staleRemoved: deletes.length,
    },
  };
}

/**
 * Commit writes in batches under Firestore's 500-operation cap. The umbrella
 * holds ~219 events today and only grows.
 *
 * @param {FirebaseFirestore.Firestore} db - Firestore instance
 * @param {Array<Function>} writes - queued writes, each adding to a batch
 * @return {Promise<void>} resolves once every batch has committed
 */
async function commitInChunks(
  db: FirebaseFirestore.Firestore,
  writes: Array<(b: FirebaseFirestore.WriteBatch) => void>,
): Promise<void> {
  for (let i = 0; i < writes.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    for (const write of writes.slice(i, i + BATCH_LIMIT)) write(batch);
    await batch.commit();
  }
}

/**
 * Rebuild every hub's stats from scratch.
 *
 * Reads, then hands every decision to `planHubRebuild`, then writes. The
 * stats come from the per-event rollups that already exist (`userStats`,
 * `taxonomyStats`), each read once, rather than from observations.
 *
 * Every write is a WHOLE-document set, never a merge:
 *
 *   - `eventHubs`: so no field from an older attribution model survives.
 *   - `hubStats`: Firestore merges nested maps key by key, so under
 *     `merge: true` a hub that lost all its 2025 events would keep its old
 *     `byYear['2025']`. A full rebuild owns the whole document.
 *
 * And any `eventHubs` doc the plan no longer contains is deleted. Without
 * that, an event whose place is removed in iNat — the fix story 7.2 relies
 * on — would keep crediting its old hub, both on the next per-sync refresh
 * and in the Wanderer badge.
 *
 * Idempotent. In `dryRun` mode it reports and writes nothing.
 *
 * @param {FirebaseFirestore.Firestore} db - Firestore instance
 * @param {object} [opts] - options
 * @param {boolean} [opts.dryRun] - report without writing
 * @return {Promise<RebuildHubStatsResult>} the report
 */
export async function rebuildAllHubStats(
  db: FirebaseFirestore.Firestore,
  opts: { dryRun?: boolean } = {},
): Promise<RebuildHubStatsResult> {
  const [hubsSnap, events, existingAttribution, userStatsSnap, taxonomyStatsSnap] =
    await Promise.all([
      db.collection("hubs").get(),
      fetchUmbrellaEvents(),
      db.collection(EVENT_HUBS_COLLECTION).get(),
      db.collection("userStats").get(),
      db.collection("taxonomyStats").get(),
    ]);

  const plan = planHubRebuild({
    hubs: hubsSnap.docs.map((d) => ({
      id: d.id,
      name: (d.data().name as string) ?? d.id,
      inatPlaceId: toPlaceId(d.data().inatPlaceId),
    })),
    events,
    existingEventHubIds: existingAttribution.docs.map((d) => d.id),
    userStats: userStatsSnap.docs.map((d) => d.data()),
    taxonomyStats: taxonomyStatsSnap.docs.map((d) => d.data()),
  });

  if (!opts.dryRun) {
    const writes: Array<(b: FirebaseFirestore.WriteBatch) => void> = [];
    for (const { slug, hubId, year } of plan.eventHubs) {
      writes.push((b) => b.set(db.collection(EVENT_HUBS_COLLECTION).doc(slug), {
        hubId,
        // Stored so refreshHubStatsForEvent can bucket by year without
        // refetching the umbrella project on every sync tick.
        year,
        resolvedAt: admin.firestore.FieldValue.serverTimestamp(),
      }));
    }
    for (const slug of plan.deletes) {
      writes.push((b) => b.delete(db.collection(EVENT_HUBS_COLLECTION).doc(slug)));
    }
    for (const { hub, stats } of plan.hubStats) {
      writes.push((b) => b.set(db.collection(HUB_STATS_COLLECTION).doc(hub.id), {
        ...buildHubPayload(hub, stats),
        // A whole-corpus figure, the same on every hub doc. Shown on the page
        // so the totals are not mistaken for the whole project's activity.
        unattributedEvents: plan.unattributedEvents,
      }));
    }
    await commitInChunks(db, writes);
  }

  // Names only on a dry run: this is a setup aid, and a real rebuild should
  // not make an extra iNat call for a field nobody reads.
  const placeNames = opts.dryRun ?
    await fetchPlaceNames(plan.report.unclaimedPlaces.map((p) => p.placeId)) :
    new Map<number, string>();

  return {
    dryRun: !!opts.dryRun,
    ...plan.report,
    unclaimedPlaces: plan.report.unclaimedPlaces
      .map((p) => ({ ...p, name: placeNames.get(p.placeId) ?? "" })),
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
      noPlace: result.unattributed.noPlace.length,
      unclaimedPlace: result.unattributed.unclaimedPlace.length,
      conflict: result.unattributed.conflict.length,
      staleRemoved: result.staleRemoved,
    });
    return result;
  },
);
