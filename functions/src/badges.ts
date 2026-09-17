// functions/src/badges.ts

import { CallableRequest, HttpsError, onCall } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import * as admin from "firebase-admin";
import rarityDataset from "./assets/rarity_scores.json";

/**
 * Achievement badges — the award engine.
 *
 * Spec: planning/story 8.1.md. Thresholds are calibrated against the live
 * project by scripts/calibrate-badges.mjs, NOT chosen by feel; the client's
 * first proposal for crabs (5/8/12) had a silver and gold nobody could ever
 * reach. They are duplicated in src/app/models/badges.ts for display; change
 * one, change both.
 */

const STATE_COLLECTION = "userBadgeState";
const AWARDS_COLLECTION = "userBadges";

/** iNat infraorder Brachyura — true crabs. Verified against /v1/taxa. */
const BRACHYURA = 121639;

/**
 * Rarity points at or above which a species counts as a "rare find".
 *
 * 60, not 90. The dataset spans all of iNat and 20.6% of its taxa score the
 * maximum, but the marine species recorded here are common — measured across
 * a spread of observers, the species actually recorded score a median of 14.
 * At 90 the median participant has zero rare finds and gold is unreachable.
 */
const RARE_AT = 60;

/**
 * Score assigned to a taxon the dataset does not know.
 *
 * Read from the dataset rather than hardcoded. It is 200 — ABOVE the real
 * 1-100 range — so an unidentifiable record would outrank every genuine find
 * and top the Rare Find badge. Records scored this way are excluded.
 */
const FALLBACK_SCORE: number = (rarityDataset as { fallbackUnknown: number }).fallbackUnknown;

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
  records: number;
  species: number;
  events: number;
  hubs: number;
  crabs: number;
  rare: number;
}

const BADGES: BadgeDefinition[] = [
  { id: "records", metric: "records", tiers: [10, 50, 200] },
  { id: "species", metric: "species", tiers: [20, 60, 150] },
  { id: "events", metric: "events", tiers: [3, 8, 20] },
  { id: "hubs", metric: "hubs", tiers: [2, 4, 6] },
  { id: "crabs", metric: "crabs", tiers: [3, 5, 7] },
  { id: "rare", metric: "rare", tiers: [1, 3, 6] },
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
  recordsByEvent?: Record<string, number>;
  species?: number[];
  crabSpecies?: number[];
  rareSpecies?: number[];
  hubs?: string[];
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
  const byEvent = state.recordsByEvent ?? {};
  const counts = Object.values(byEvent);
  return {
    records: counts.reduce((n, v) => n + (v ?? 0), 0),
    // An event counts once the participant has recorded at it — which is what
    // having a non-zero entry here means.
    events: counts.filter((v) => v > 0).length,
    species: state.species?.length ?? 0,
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
  records: number;
  species: Set<number>;
  crabSpecies: Set<number>;
  rareSpecies: Set<number>;
}

/**
 * Fold an event's observations into per-participant contributions.
 *
 * Exported for testing: this is where the clade and rarity rules are applied,
 * and they are the two easiest things to get quietly wrong.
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
      c = { records: 0, species: new Set(), crabSpecies: new Set(), rareSpecies: new Set() };
      byUser.set(userId, c);
    }

    c.records++;

    const taxonId = obs.taxonId as number | null;
    if (typeof taxonId !== "number") continue;
    c.species.add(taxonId);

    if (isInClade(obs.taxonAncestry as string, BRACHYURA)) {
      c.crabSpecies.add(taxonId);
    }

    // Fallback-scored records are excluded: see FALLBACK_SCORE.
    const score = obs.score as number | undefined;
    if (typeof score === "number" && score >= RARE_AT && score !== FALLBACK_SCORE) {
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

    // An event excluded from hub stats (national/festival) still counts toward
    // a participant's records and species — it just belongs to no hub, so it
    // contributes nothing to Wanderer.
    const data = attribution.data();
    const hubId = data?.excludedFromStats === true ?
      undefined :
      (data?.hubId as string | undefined);

    const contributions = foldObservations(obsData);
    const union = admin.firestore.FieldValue.arrayUnion;
    const batch = db.batch();

    for (const [userId, c] of contributions) {
      const state: Record<string, unknown> = {
        // Dot path so only THIS event's entry is replaced, leaving every other
        // event's contribution untouched.
        [`recordsByEvent.${eventSlug}`]: c.records,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      };
      if (c.species.size) state["species"] = union(...c.species);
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
    if (d.excludedFromStats !== true && typeof d.hubId === "string") {
      hubByEvent.set(doc.id, d.hubId);
    }
  });

  // Group by user, then by event, so recordsByEvent comes out right.
  const byUser = new Map<string, {
    recordsByEvent: Record<string, number>;
    species: Set<number>;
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
        recordsByEvent: {}, species: new Set(), crabSpecies: new Set(),
        rareSpecies: new Set(), hubs: new Set(),
      };
      byUser.set(userId, u);
    }

    u.recordsByEvent[eventId] = (u.recordsByEvent[eventId] ?? 0) + 1;
    const hub = hubByEvent.get(eventId);
    if (hub) u.hubs.add(hub);

    const taxonId = obs.taxonId as number | null;
    if (typeof taxonId !== "number") return;
    u.species.add(taxonId);
    if (isInClade(obs.taxonAncestry as string, BRACHYURA)) u.crabSpecies.add(taxonId);
    const score = obs.score as number | undefined;
    if (typeof score === "number" && score >= RARE_AT && score !== FALLBACK_SCORE) {
      u.rareSpecies.add(taxonId);
    }
  });

  // Reduce to the six measurements per participant, which is what both the
  // tier spread and the sample are built from.
  const valuesByUser = new Map<string, BadgeValues>();
  for (const [userId, u] of byUser) {
    valuesByUser.set(userId, valuesFromState({
      recordsByEvent: u.recordsByEvent,
      species: [...u.species],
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
    .sort((a, b) => b[1].records - a[1].records)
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
        species: [...u.species],
        crabSpecies: [...u.crabSpecies],
        rareSpecies: [...u.rareSpecies],
        hubs: [...u.hubs],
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
