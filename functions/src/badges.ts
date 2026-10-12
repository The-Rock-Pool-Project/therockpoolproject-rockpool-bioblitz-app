// functions/src/badges.ts

import { CallableRequest, HttpsError, onCall } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import * as admin from "firebase-admin";

/**
 * Achievement badges — the award engine.
 *
 * Spec: "BRPC Badge levels", Ben Holt, 2026-10-05 (rpubs.com/hamletben/
 * brpcbadges), which supersedes the thresholds in planning/story 8.1.md.
 * Thresholds are duplicated in src/app/models/badges.ts for display; change
 * one, change both.
 *
 * THE THRESHOLDS ARE DELIBERATELY ASPIRATIONAL. They were derived from the
 * FULL Big Rock Pool Challenge dataset on iNaturalist, while this app only
 * stores observations by people who joined an app team (syncObservations
 * drops the rest). Client decision, 2026-10-06: ship Ben's numbers as
 * published, because the intent is to bring every participant into the app.
 * So do not "fix" a badge that looks unreachable — Crab Hunter gold at 20
 * species is above the 11 any one person has ever recorded, and that is
 * known and accepted.
 *
 * scripts/calibrate-badges.mjs still measures the ladder against live data.
 * It will now report Crab Hunter gold as UNREACHABLE. That is expected.
 */

const STATE_COLLECTION = "userBadgeState";
const AWARDS_COLLECTION = "userBadges";

/** iNat infraorder Brachyura — true crabs. Verified against /v1/taxa. */
const BRACHYURA = 121639;

/** iNat infraorder Anomura — hermit crabs, squat lobsters, porcelain crabs. */
const ANOMURA = 123825;

/**
 * The clades Crab Hunter counts.
 *
 * Anomura was missing until 2026-10-06 and it is not a rounding error: nine
 * of the 27 species in Ben's list are Anomura (Clibanarius, Diogenes, both
 * Galathea, both Pagurus, Pisidia, Porcellana). Counting Brachyura alone
 * capped the project ceiling at 21 species rather than 27.
 */
const CRAB_CLADES = [BRACHYURA, ANOMURA] as const;

/**
 * Rarity points at or above which a taxon counts as a "rare find".
 *
 * 50, per Ben's doc. It was 60, calibrated locally on the species actually
 * recorded here (median 14, p75 25, p90 36), and the client chose the
 * published figure on 2026-10-06 so our numbers and his analysis cannot
 * drift. Dataset-wide this admits 22,513 of 37,810 taxa rather than 19,597.
 */
const RARE_AT = 50;

/**
 * NO FALLBACK GUARD HERE ANY MORE, and that is not an omission.
 *
 * A taxon the dataset does not know used to score 200 — above the real 1-100
 * range — so an unidentifiable record outranked every genuine find and would
 * have topped Rare Find. This file carried an explicit
 * `score !== FALLBACK_SCORE` guard to keep those out.
 *
 * The client set that fallback to 0 on 2026-10-08. An unknown taxon now
 * scores below RARE_AT on its own, so the guard had become a comparison
 * against 0 that could never exclude anything. The behaviour is unchanged:
 * Rare Find still ignores records nobody has identified. It is simply the
 * rare bar doing the work rather than a sentinel.
 *
 * If the fallback is ever raised back above RARE_AT, this needs a real guard
 * again — and it should test `source === "fallback"` from the scoring engine,
 * not a magic number.
 */

/** A badge's three thresholds, ascending. */
type Tiers = readonly [number, number, number];

interface BadgeDefinition {
  id: string;
  /** Which measurement it reads. */
  metric: keyof BadgeValues;
  tiers: Tiers;
}

/** The six measurements every badge is derived from. */
interface BadgeValues {
  /** Rock Pooler. Rarity points summed, NOT a count of records. */
  points: number;
  species: number;
  events: number;
  hubs: number;
  crabs: number;
  rare: number;
}

/**
 * The ladders.
 *
 * `id` is a PERSISTED KEY: it names the field in `userBadges/{uid}` and the
 * badge in src/app/models/badges.ts. Renaming one orphans awards already
 * written under the old name, and awards are never revoked, so the orphan is
 * invisible rather than corrected. `records` became `points` on 2026-10-06
 * when the metric changed from a count to a sum; that rename is safe only
 * because badges have never been deployed to production (prod is eedb80f,
 * which predates them). Staging state is rebuilt by rebuildUserBadges.
 */
const BADGES: BadgeDefinition[] = [
  { id: "points", metric: "points", tiers: [100, 1000, 10000] },
  { id: "species", metric: "species", tiers: [25, 100, 250] },
  { id: "events", metric: "events", tiers: [2, 5, 10] },
  { id: "hubs", metric: "hubs", tiers: [2, 3, 5] },
  { id: "crabs", metric: "crabs", tiers: [5, 10, 20] },
  { id: "rare", metric: "rare", tiers: [1, 5, 10] },
];

/**
 * The append-only state we keep per participant.
 *
 * Shape follows from the never-revoked rule in story 8.1. Because a tier can
 * only ever rise, state can accumulate and never shrink — which also makes it
 * cheap, since a sync only has to fold in the event it just processed rather
 * than re-reading a participant's whole history.
 *
 * `recordsByEvent` is keyed by event ON PURPOSE: re-syncing an event REPLACES
 * its entry, where a plain counter would double-count. It also yields the
 * event count for free, as the number of keys.
 */
interface BadgeState {
  /** ALL records per event, whatever their grade. Feeds Regular. */
  recordsByEvent?: Record<string, number>;
  /**
   * Research Grade rarity points per event. Feeds Rock Pooler.
   *
   * SEPARATE FROM recordsByEvent ON PURPOSE. The two metrics diverged when
   * Rock Pooler became a points sum: an event where somebody recorded plenty
   * but nothing reached Research Grade scores zero points, and if the two
   * shared one map that event would silently stop counting toward Regular,
   * which is explicitly all-grades.
   */
  pointsByEvent?: Record<string, number>;
  /**
   * Research Grade taxa, id -> iNat ancestry. Feeds Naturalist.
   *
   * The ancestry is carried because Naturalist is leaf-pruned and pruning
   * cannot be done incrementally: whether a taxon is a leaf depends on every
   * other taxon the participant has recorded, including ones found at other
   * events months earlier.
   */
  speciesTaxa?: Record<string, string>;
  crabSpecies?: number[];
  rareSpecies?: number[];
  hubs?: string[];
  /** Pre-2026-10-06 shape: bare taxon ids, no ancestry. Read-only. */
  species?: number[];
}

/**
 * Whether an observation reached Research Grade.
 *
 * `actualScore` is set to the rarity score when iNat reports
 * `quality_grade === "research"` and null otherwise (syncObservations), so
 * its presence IS the grade. Observations written before that field existed
 * read as not-graded and are backfilled the next time the event syncs.
 *
 * @param {FirebaseFirestore.DocumentData} obs a stored observation
 * @return {boolean} true when the record is Research Grade
 */
export function isResearchGrade(obs: FirebaseFirestore.DocumentData): boolean {
  return typeof obs.actualScore === "number";
}

/**
 * Count the taxa that are leaves of the recorded set.
 *
 * Ben's rule: "where both an ancestor and one of its descendants have been
 * recorded, the ancestor is removed from the count". Recording Carcinus and
 * Carcinus maenas is one taxon, not two.
 *
 * iNat's `ancestry` field lists a taxon's ancestors and does NOT include the
 * taxon itself. The `part !== id` guard exists in case that ever changes: if
 * a taxon appeared in its own ancestry it would prune itself and Naturalist
 * would read zero for everybody, which is the kind of failure that looks
 * like an empty database rather than a bug.
 *
 * @param {Record<string, string>} taxa taxon id -> slash-separated ancestry
 * @return {number} how many of those taxa no recorded descendant supersedes
 */
export function pruneToLeaves(taxa: Record<string, string>): number {
  const ids = Object.keys(taxa);
  if (ids.length < 2) return ids.length;

  const ancestors = new Set<string>();
  for (const [id, ancestry] of Object.entries(taxa)) {
    if (!ancestry) continue;
    for (const part of ancestry.split("/")) {
      if (part && part !== id) ancestors.add(part);
    }
  }
  return ids.filter((id) => !ancestors.has(id)).length;
}

/**
 * Whether a taxon sits inside a clade, by its iNat ancestry string.
 *
 * Ancestry is slash-separated ids ("48460/47126/.../47124"). Matching on the
 * padded string avoids the substring trap where clade 4757 would match inside
 * taxon 475712.
 *
 * @param {string} ancestry slash-separated ancestor ids
 * @param {number} cladeId the clade to test for
 * @return {boolean} true when the taxon descends from the clade
 */
export function isInClade(ancestry: string | null | undefined, cladeId: number): boolean {
  if (!ancestry) return false;
  return `/${ancestry}/`.includes(`/${cladeId}/`);
}

/**
 * Reduce a participant's state document to the six badge measurements.
 *
 * @param {BadgeState} state the stored state
 * @return {BadgeValues} the measurements
 */
export function valuesFromState(state: BadgeState): BadgeValues {
  const counts = Object.values(state.recordsByEvent ?? {});
  const points = Object.values(state.pointsByEvent ?? {});

  // THE MIGRATION WINDOW, and why this is a max rather than a preference.
  //
  // Pre-2026-10-06 state has `species` (bare ids) and no `speciesTaxa`.
  // refreshBadgesForEvent merges in only the event it just synced, so between
  // the deploy and a full rebuild a participant has BOTH: a complete legacy
  // list and a speciesTaxa holding one event's worth. Preferring the new
  // field there would collapse "142 of 250 species" to "6 of 25" while the
  // Silver pill stayed attached, because tiers are never revoked. That reads
  // as a broken screen.
  //
  // rebuildAllUserBadges writes with a replacing set, so it drops `species`
  // and this max stops applying the moment a rebuild has run. Until then the
  // figure can only be too HIGH by the amount pruning would remove, which is
  // the harmless direction.
  const species = Math.max(
    state.speciesTaxa ? pruneToLeaves(state.speciesTaxa) : 0,
    state.species?.length ?? 0,
  );

  return {
    points: points.reduce((n, v) => n + (v ?? 0), 0),
    // An event counts once the participant has recorded at it — which is what
    // having a non-zero entry here means. Read from recordsByEvent, never
    // pointsByEvent: attendance is all-grades.
    events: counts.filter((v) => v > 0).length,
    species,
    crabs: state.crabSpecies?.length ?? 0,
    rare: state.rareSpecies?.length ?? 0,
    hubs: state.hubs?.length ?? 0,
  };
}

/**
 * The tier a value has reached: 0 unearned, 3 gold.
 *
 * @param {number} value the measurement
 * @param {Tiers} tiers the badge's thresholds
 * @return {number} 0-3
 */
export function tierFor(value: number, tiers: Tiers): number {
  return tiers.filter((t) => value >= t).length;
}

/**
 * Work out which awards to write for a participant.
 *
 * Only ever returns a RAISE. A tier already held is never lowered or removed,
 * even if the underlying count falls — an iNat re-identification can reduce a
 * distinct-species count, and taking a badge back from someone who has already
 * been shown it is the worst outcome for a feature whose whole purpose is
 * recognition.
 *
 * @param {BadgeValues} values current measurements
 * @param {Record<string, { tier: number }>} held tiers already awarded
 * @return {Record<string, unknown>} merge payload, empty when nothing changed
 */
export function awardsToWrite(
  values: BadgeValues,
  held: Record<string, { tier: number }>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const badge of BADGES) {
    const tier = tierFor(values[badge.metric], badge.tiers);
    if (tier > (held[badge.id]?.tier ?? 0)) {
      out[badge.id] = { tier, earnedAt: admin.firestore.FieldValue.serverTimestamp() };
    }
  }
  return out;
}

/** What one event contributes to one participant. */
interface EventContribution {
  /** All records, any grade. */
  records: number;
  /** Research Grade rarity points. */
  points: number;
  /** Research Grade taxa, id -> ancestry. */
  speciesTaxa: Map<number, string>;
  crabSpecies: Set<number>;
  rareSpecies: Set<number>;
}

/**
 * Fold an event's observations into per-participant contributions.
 *
 * Exported for testing: this is where the grade, clade, rank and rarity rules
 * are applied, and every one of them produces a plausible wrong number rather
 * than an error when it goes astray.
 *
 * Four of the six badges count Research Grade only (Ben's doc); Regular and
 * Wanderer count everything, because attendance is attendance whether or not
 * the community has agreed on the identification yet.
 *
 * @param {FirebaseFirestore.DocumentData[]} observations the event's records
 * @return {Map<string, EventContribution>} contribution by user id
 */
export function foldObservations(
  observations: FirebaseFirestore.DocumentData[],
): Map<string, EventContribution> {
  const byUser = new Map<string, EventContribution>();

  for (const obs of observations) {
    const userId = obs.userId as string;
    if (!userId) continue;

    let c = byUser.get(userId);
    if (!c) {
      c = {
        records: 0, points: 0, speciesTaxa: new Map(),
        crabSpecies: new Set(), rareSpecies: new Set(),
      };
      byUser.set(userId, c);
    }

    // Counted first and unconditionally: Regular is an all-grades badge.
    c.records++;

    if (!isResearchGrade(obs)) continue;
    c.points += obs.actualScore as number;

    const taxonId = obs.taxonId as number | null;
    if (typeof taxonId !== "number") continue;
    const ancestry = (obs.taxonAncestry as string) ?? "";
    c.speciesTaxa.set(taxonId, ancestry);

    // Crabs are species-level only, per Ben's doc, so a record left at genus
    // ("a Carcinus") does not count toward a species tally.
    if (obs.taxonRank === "species" &&
        CRAB_CLADES.some((clade) => isInClade(ancestry, clade))) {
      c.crabSpecies.add(taxonId);
    }

    // An unknown taxon scores 0 and so fails this bar on its own; see the
    // note where the old fallback guard used to live.
    const score = obs.score as number | undefined;
    if (typeof score === "number" && score >= RARE_AT) {
      c.rareSpecies.add(taxonId);
    }
  }

  return byUser;
}

/**
 * Recompute badges for everyone who recorded at one event.
 *
 * Called at the end of syncSingleEvent, beside refreshHubStatsForEvent, and
 * holds to the same contract: it swallows its own errors, because a rollup
 * failing must never fail the sync that triggered it.
 *
 * @param {FirebaseFirestore.Firestore} db Firestore instance
 * @param {string} eventSlug the event that just synced
 * @param {FirebaseFirestore.DocumentData[]} [observations] the event's records,
 *   when the caller has already loaded them. recalculateStatsForEvent reads
 *   exactly this set immediately before, so the sync path passes them in
 *   rather than paying for a second identical read every minute. Omitted by
 *   the backfill, which has no pre-read set.
 * @return {Promise<void>} resolves when done or skipped
 */
export async function refreshBadgesForEvent(
  db: FirebaseFirestore.Firestore,
  eventSlug: string,
  observations?: FirebaseFirestore.DocumentData[],
): Promise<void> {
  try {
    const [obsData, attribution] = await Promise.all([
      observations ??
        db.collection("observations").where("eventId", "==", eventSlug).get()
          .then((snap) => snap.docs.map((d) => d.data())),
      db.collection("eventHubs").doc(eventSlug).get(),
    ]);
    if (!obsData.length) return;

    // An event with no eventHubs doc still counts toward a participant's
    // records and species — it just belongs to no hub, so it contributes
    // nothing to Wanderer.
    const hubId = attribution.data()?.hubId as string | undefined;

    const contributions = foldObservations(obsData);
    const union = admin.firestore.FieldValue.arrayUnion;
    const batch = db.batch();

    for (const [userId, c] of contributions) {
      const state: Record<string, unknown> = {
        // Dot path so only THIS event's entry is replaced, leaving every other
        // event's contribution untouched.
        [`recordsByEvent.${eventSlug}`]: c.records,
        [`pointsByEvent.${eventSlug}`]: c.points,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      // A nested map rather than a dot path: taxon ids are numeric and would
      // need escaping in a field path. `set` with merge deep-merges maps, so
      // this adds keys without dropping taxa found at other events.
      if (c.speciesTaxa.size) {
        state["speciesTaxa"] = Object.fromEntries(
          [...c.speciesTaxa].map(([id, ancestry]) => [String(id), ancestry]),
        );
      }
      if (c.crabSpecies.size) state["crabSpecies"] = union(...c.crabSpecies);
      if (c.rareSpecies.size) state["rareSpecies"] = union(...c.rareSpecies);
      if (hubId) state["hubs"] = union(hubId);

      batch.set(db.collection(STATE_COLLECTION).doc(userId), state, { merge: true });
    }
    await batch.commit();

    await awardForUsers(db, [...contributions.keys()]);
    logger.info("[badges] refreshed after event sync", {
      eventSlug, participants: contributions.size,
    });
  } catch (err) {
    logger.warn("[badges] refresh after sync failed", { eventSlug, err });
  }
}

/**
 * Read state for the given users and raise any tiers they have reached.
 *
 * @param {FirebaseFirestore.Firestore} db Firestore instance
 * @param {string[]} userIds who to check
 * @return {Promise<number>} how many participants had an award raised
 */
async function awardForUsers(
  db: FirebaseFirestore.Firestore,
  userIds: string[],
): Promise<number> {
  if (!userIds.length) return 0;

  const [states, awards] = await Promise.all([
    db.getAll(...userIds.map((id) => db.collection(STATE_COLLECTION).doc(id))),
    db.getAll(...userIds.map((id) => db.collection(AWARDS_COLLECTION).doc(id))),
  ]);

  const batch = db.batch();
  let changed = 0;
  for (const [i, userId] of userIds.entries()) {
    const values = valuesFromState((states[i].data() ?? {}) as BadgeState);
    const held = (awards[i].data() ?? {}) as Record<string, { tier: number }>;
    const toWrite = awardsToWrite(values, held);
    if (Object.keys(toWrite).length === 0) continue;
    batch.set(db.collection(AWARDS_COLLECTION).doc(userId), toWrite, { merge: true });
    changed++;
  }
  if (changed) await batch.commit();
  return changed;
}

/**
 * Rebuild every participant's badge state from scratch.
 *
 * Walks all observations once and groups in memory, the same approach
 * rebuildHubStats uses. Idempotent: the state it produces depends only on the
 * observations, so running it twice gives the same answer.
 *
 * Note it REPLACES state rather than merging, which is the one place tiers
 * could in principle fall — but awards are written separately and only ever
 * raised, so a rebuild cannot take a badge away from anyone.
 *
 * @param {FirebaseFirestore.Firestore} db Firestore instance
 * @param {object} opts pass `{dryRun: true}` to compute and report without
 *   writing anything. Worth using first: a state rebuild is repeatable, but
 *   the awards it triggers are permanent, so an over-award cannot be undone.
 * @return {Promise<object>} summary counts, the tier spread per badge, and the
 *   busiest participants for checking against iNat by eye
 */
export async function rebuildAllUserBadges(
  db: FirebaseFirestore.Firestore,
  opts: { dryRun?: boolean } = {},
): Promise<{
  dryRun: boolean;
  participants: number;
  observations: number;
  awarded: number;
  /** How many participants would sit at each tier, per badge. */
  tierSpread: Record<string, { bronze: number; silver: number; gold: number }>;
  /** The busiest participants, for eyeballing against iNat. */
  sample: Array<{ userId: string } & BadgeValues>;
}> {
  const [obsSnap, hubsSnap] = await Promise.all([
    db.collection("observations").get(),
    db.collection("eventHubs").get(),
  ]);

  const hubByEvent = new Map<string, string>();
  hubsSnap.forEach((doc) => {
    const d = doc.data();
    if (typeof d.hubId === "string") {
      hubByEvent.set(doc.id, d.hubId);
    }
  });

  // Group by user, then by event, so recordsByEvent comes out right.
  const byUser = new Map<string, {
    recordsByEvent: Record<string, number>;
    pointsByEvent: Record<string, number>;
    speciesTaxa: Record<string, string>;
    crabSpecies: Set<number>;
    rareSpecies: Set<number>;
    hubs: Set<string>;
  }>();

  obsSnap.forEach((doc) => {
    const obs = doc.data();
    const userId = obs.userId as string;
    const eventId = obs.eventId as string;
    if (!userId || !eventId) return;

    let u = byUser.get(userId);
    if (!u) {
      u = {
        recordsByEvent: {}, pointsByEvent: {}, speciesTaxa: {},
        crabSpecies: new Set(), rareSpecies: new Set(), hubs: new Set(),
      };
      byUser.set(userId, u);
    }

    // All-grades, both of them: Regular and Wanderer.
    u.recordsByEvent[eventId] = (u.recordsByEvent[eventId] ?? 0) + 1;
    const hub = hubByEvent.get(eventId);
    if (hub) u.hubs.add(hub);

    // Everything below is Research Grade only. Kept in step with
    // foldObservations by hand; the two walk the same rules over different
    // shapes, and a test pins them to the same answer.
    if (!isResearchGrade(obs)) return;
    u.pointsByEvent[eventId] = (u.pointsByEvent[eventId] ?? 0) + (obs.actualScore as number);

    const taxonId = obs.taxonId as number | null;
    if (typeof taxonId !== "number") return;
    const ancestry = (obs.taxonAncestry as string) ?? "";
    u.speciesTaxa[String(taxonId)] = ancestry;

    if (obs.taxonRank === "species" &&
        CRAB_CLADES.some((clade) => isInClade(ancestry, clade))) {
      u.crabSpecies.add(taxonId);
    }
    // Same as the per-event path: an unknown taxon scores 0 and fails this
    // bar without needing a fallback guard.
    const score = obs.score as number | undefined;
    if (typeof score === "number" && score >= RARE_AT) {
      u.rareSpecies.add(taxonId);
    }
  });

  // Reduce to the six measurements per participant, which is what both the
  // tier spread and the sample are built from.
  const valuesByUser = new Map<string, BadgeValues>();
  for (const [userId, u] of byUser) {
    valuesByUser.set(userId, valuesFromState({
      recordsByEvent: u.recordsByEvent,
      pointsByEvent: u.pointsByEvent,
      speciesTaxa: u.speciesTaxa,
      crabSpecies: [...u.crabSpecies],
      rareSpecies: [...u.rareSpecies],
      hubs: [...u.hubs],
    }));
  }

  const tierSpread: Record<string, { bronze: number; silver: number; gold: number }> = {};
  for (const badge of BADGES) {
    const counts = { bronze: 0, silver: 0, gold: 0 };
    for (const values of valuesByUser.values()) {
      const tier = tierFor(values[badge.metric], badge.tiers);
      if (tier >= 1) counts.bronze++;
      if (tier >= 2) counts.silver++;
      if (tier >= 3) counts.gold++;
    }
    tierSpread[badge.id] = counts;
  }

  const sample = [...valuesByUser.entries()]
    .sort((a, b) => b[1].points - a[1].points)
    .slice(0, 10)
    .map(([userId, v]) => ({ userId, ...v }));

  // A dry run stops here. It matters more than it does for hub stats: awards
  // are never revoked, so an over-award cannot be undone — there is no way
  // back from having shown someone Gold.
  if (opts.dryRun) {
    return {
      dryRun: true,
      participants: valuesByUser.size,
      observations: obsSnap.size,
      awarded: 0,
      tierSpread,
      sample,
    };
  }

  // Firestore caps a batch at 500 operations.
  const ids = [...byUser.keys()];
  for (let i = 0; i < ids.length; i += 400) {
    const batch = db.batch();
    for (const userId of ids.slice(i, i + 400)) {
      const u = byUser.get(userId);
      if (!u) continue;
      batch.set(db.collection(STATE_COLLECTION).doc(userId), {
        recordsByEvent: u.recordsByEvent,
        pointsByEvent: u.pointsByEvent,
        speciesTaxa: u.speciesTaxa,
        crabSpecies: [...u.crabSpecies],
        rareSpecies: [...u.rareSpecies],
        hubs: [...u.hubs],
        // No `species` key: this `set` has no merge, so it REPLACES the
        // document and the pre-2026-10-06 bare-id list goes with it. Do not
        // add FieldValue.delete() here — it is only legal on update() or a
        // merging set(), and would throw.
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();
  }

  let awarded = 0;
  for (let i = 0; i < ids.length; i += 200) {
    awarded += await awardForUsers(db, ids.slice(i, i + 200));
  }

  return {
    dryRun: false,
    participants: ids.length,
    observations: obsSnap.size,
    awarded,
    tierSpread,
    sample,
  };
}

/**
 * Admin-triggered rebuild of every participant's badges.
 *
 * Same admin gate as rebuildHubStats and forceEventSync: an `admins/{uid}`
 * doc must exist. The client check only hides UI; this is the real boundary.
 *
 * Pass `{ dryRun: true }` to see what WOULD be awarded without writing. Do
 * that first: awards are permanent by design, so a bad run cannot be undone.
 *
 * Note this populates EVERY participant, not the admin who called it — one run
 * backfills the whole user base. Ongoing updates need no trigger at all;
 * refreshBadgesForEvent handles them on each sync.
 */
export const rebuildUserBadges = onCall(
  { region: "europe-west2", timeoutSeconds: 540, memory: "1GiB" },
  async (request: CallableRequest<{ dryRun?: boolean } | undefined>) => {
    if (!request.auth) {
      throw new HttpsError("failed-precondition", "Authentication required");
    }
    const db = admin.firestore();
    const uid = request.auth.uid;
    const adminSnap = await db.doc(`admins/${uid}`).get();
    if (!adminSnap.exists) {
      logger.warn("[rebuildUserBadges] non-admin attempt", { uid });
      throw new HttpsError("permission-denied", "Admin access required");
    }

    const dryRun = !!request.data?.dryRun;
    logger.info("[rebuildUserBadges] starting", { uid, dryRun });
    const result = await rebuildAllUserBadges(db, { dryRun });
    logger.info("[rebuildUserBadges] complete", {
      uid, dryRun,
      participants: result.participants,
      observations: result.observations,
      awarded: result.awarded,
    });
    return result;
  },
);
