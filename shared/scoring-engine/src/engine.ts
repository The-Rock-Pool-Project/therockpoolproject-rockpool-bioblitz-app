/**
 * Pure scoring engine for The Rock Pool Project's BioBlitz Battle.
 *
 * No Firebase, no Angular, no IO — this file is portable TypeScript that runs
 * byte-identical in both the Cloud Functions backend (during sync aggregation)
 * and the Angular demo page. It is a direct port of the client's R Shiny
 * reference application.
 *
 *   R reference:
 *     - league tab module.R:142-162  per-player leaf-prune + dedup
 *     - league tab module.R:194-263  team aggregation
 *     - app.R:440-460                Score2.1 join + community-taxon override + 200 fallback
 *
 * Public entry point: `scoreObservations(obs, dataset)`.
 *
 * Pipeline (per group of observations belonging to the same user, then again
 * per team across the union of its members' observations):
 *
 *   1. Build the set of ancestor taxon IDs across the group's observations.
 *   2. Drop any observation whose own taxon ID appears in that ancestor set
 *      (the "leaf prune" — a coarser ID is always covered by a more specific
 *      sibling/descendant).
 *   3. Dedup remaining observations by taxon ID — each taxon counts once per
 *      group regardless of how many times it was recorded.
 *   4. Sum the points (looked up from the rarity dataset, with a community-
 *      taxon override and a fallback for unknown taxa).
 *
 * The verified branch re-runs the same four steps using the community-taxon
 * fields instead of the author-taxon fields, and excludes any observation
 * without a community taxon. Observations contribute to `total` regardless of
 * community status; only those with a community taxon contribute to `verified`.
 */

import {
  PrunedEntry,
  RawObservation,
  ScoreBranch,
  ScoreBreakdown,
  ScoreSource,
  ScoredObservation,
  ScoringDataset,
  ScoringResult,
  TaxonAggregate,
  TaxonId,
  TeamId,
  UserId,
} from './types';

/**
 * Parse iNaturalist's `taxon.ancestry` string into a numeric array.
 *
 * iNat returns ancestry as a `/`-separated chain of parent taxon IDs, ordered
 * root → immediate parent. The taxon itself is NOT included. For example,
 * Carcinus maenas (47201) has ancestry "48460/1/47120/.../47200" where 47200
 * is the genus Carcinus.
 *
 * Empty/null inputs yield an empty array. Non-numeric segments are dropped
 * defensively; the live iNat data has never produced any.
 */
function parseAncestry(anc: string | null | undefined): TaxonId[] {
  if (!anc) return [];
  const out: TaxonId[] = [];
  for (const part of anc.split('/')) {
    const n = Number(part);
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

/**
 * Pick the taxon ID to use for the current scoring branch.
 *
 * R parity:
 *   - 'total'    branch → `taxon_id`           (league tab module.R:147, player_dat)
 *   - 'verified' branch → `community_taxon_id` (league tab module.R:158, com_nodes)
 *
 * The cast to `TaxonId` for the verified branch is safe because callers only
 * route observations into the verified branch after filtering out those with a
 * null `communityTaxonId` (see `scoreGroup`).
 */
function effectiveTaxonId(obs: RawObservation, branch: ScoreBranch): TaxonId {
  return branch === 'verified' ? (obs.communityTaxonId as TaxonId) : obs.taxonId;
}

/**
 * Pick the ancestry string to use for the current scoring branch — same
 * convention as {@link effectiveTaxonId}. Used to build the ancestor set for
 * leaf pruning.
 */
function effectiveAncestry(obs: RawObservation, branch: ScoreBranch): string {
  return branch === 'verified'
    ? (obs.communityTaxonAncestry as string)
    : obs.taxonAncestry;
}

/**
 * iNat taxon ranks for which the client wants a single-level walk up the
 * ancestry chain when the leaf taxon isn't in the rarity dataset. These are
 * the ranks where the dataset is typically authored at the parent species
 * level — subspecies / variety / complex records are too fine to score in
 * their own right, so we credit the parent's points instead.
 *
 * Per the client (BH, June 2026):
 *
 *     If taxon_id is not in the rarity score table:
 *       - If taxon_rank is subspecies, variety, or complex:
 *           take the final taxon ID from taxon_ancestry
 *           look up that taxon ID in the rarity score table
 *           if found, use its score
 *           if not found, assign 200
 *       - For all other missing taxa: assign 200
 *
 * Match is case-insensitive but iNat always lowercases these in practice.
 */
const FINE_RANKS_FOR_PARENT_WALK = new Set<string>([
  'subspecies',
  'variety',
  'complex',
]);

/**
 * Return the immediate parent taxon ID from an iNat ancestry string. iNat's
 * `taxon.ancestry` is root → immediate parent (the taxon itself NOT included),
 * so the immediate parent is the last `/`-segment. Returns `null` for empty,
 * malformed, or single-segment ancestries.
 */
function immediateParentId(ancestry: string | null | undefined): TaxonId | null {
  if (!ancestry) return null;
  const parts = ancestry.split('/');
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const n = Number(parts[i]);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/**
 * Decide how many points an observation contributes. Implements the R
 * reference (`app.R:453-459`) — community taxon wins over author taxon —
 * with the rank-aware single-level walk added in June 2026.
 *
 * Order of preference:
 *   1. `communityTaxonId` hits the dataset → community-taxon points.
 *   2. `communityTaxonId` set but missed AND its rank ∈ {subspecies, variety,
 *      complex} → take the last id in `communityTaxonAncestry`; if THAT hits
 *      the dataset, use its points.
 *   3. `taxonId` hits the dataset → author-taxon points.
 *   4. `taxonId` missed AND `taxonRank` ∈ fine-ranks → walk to the last id in
 *      `taxonAncestry`; if hit, use those points.
 *   5. Otherwise → `fallbackUnknown`, which is **0** here and 200 in the R
 *      app. The one deliberate divergence: client decision 2026-10-08, see
 *      planning/scoring validation strategy.md, Outstanding Item 2.
 *
 * The `source` field on the returned record tells callers which branch fired,
 * which the demo UI surfaces as a "(community)" / "(parent)" / "(fallback)"
 * tag.
 */
function assignPoints(
  obs: RawObservation,
  dataset: ScoringDataset
): { points: number; source: ScoreSource } {
  // Community taxon — try direct hit, then parent walk for fine-rank taxa.
  if (obs.communityTaxonId != null) {
    const direct = dataset.lookup.get(obs.communityTaxonId);
    if (direct != null) return { points: direct, source: 'communityTaxon' };

    if (obs.communityTaxonRank && FINE_RANKS_FOR_PARENT_WALK.has(obs.communityTaxonRank.toLowerCase())) {
      const parentId = immediateParentId(obs.communityTaxonAncestry);
      if (parentId != null) {
        const parentPoints = dataset.lookup.get(parentId);
        if (parentPoints != null) return { points: parentPoints, source: 'communityTaxonParent' };
      }
    }
  }

  // Author taxon — same pattern.
  const direct = dataset.lookup.get(obs.taxonId);
  if (direct != null) return { points: direct, source: 'taxon' };

  if (obs.taxonRank && FINE_RANKS_FOR_PARENT_WALK.has(obs.taxonRank.toLowerCase())) {
    const parentId = immediateParentId(obs.taxonAncestry);
    if (parentId != null) {
      const parentPoints = dataset.lookup.get(parentId);
      if (parentPoints != null) return { points: parentPoints, source: 'taxonParent' };
    }
  }

  // Keyed on the record, not on the branch: see
  // ScoringDataset.fallbackUnknownResearch for why both branches must agree.
  return {
    points: obs.researchGrade ?
      dataset.fallbackUnknownResearch :
      dataset.fallbackUnknown,
    source: 'fallback',
  };
}

/**
 * Leaf-prune then dedup, the heart of the scoring algorithm.
 *
 * R parity (`league tab module.R:147-162`):
 *
 *     player_nodes     <- unique(unlist(strsplit(player_dat$taxon_ancestry, "/")))
 *     player_dat_leaf  <- subset(player_dat, !taxon_id %in% player_nodes)
 *     player_score     <- sum(subset(player_dat_leaf, !duplicated(taxon_id))$Score2.1, na.rm = TRUE)
 *
 * The four steps:
 *
 *   1. Build the ancestor set: union of every ancestor ID appearing in any
 *      observation's effective ancestry string.
 *   2. Leaf prune: keep an observation only if its own effective taxon ID is
 *      NOT in that ancestor set. (If a more specific sibling/descendant was
 *      also recorded, this taxon's ID will appear in that other obs's
 *      ancestry, and so this coarser obs is dropped.)
 *   3. Dedup by effective taxon ID, keeping the earliest-observed observation
 *      so the trace output is deterministic.
 *   4. Score each survivor via {@link assignPoints} and sum.
 *
 * In addition to the score, this returns enough trace information for the
 * demo UI to explain the result observation by observation: which obs were
 * pruned, why, and (for `pruned-by-leaf`) which obs covered them.
 */
function leafPruneAndDedup(
  obs: readonly RawObservation[],
  dataset: ScoringDataset,
  branch: ScoreBranch
): { score: number; kept: ScoredObservation[]; pruned: PrunedEntry[] } {
  // Step 1 — ancestor set.
  const ancestors = new Set<TaxonId>();
  for (const o of obs) {
    for (const id of parseAncestry(effectiveAncestry(o, branch))) {
      ancestors.add(id);
    }
  }

  // Step 2 — leaf prune.
  const leafObs: RawObservation[] = [];
  const prunedByLeaf: PrunedEntry[] = [];
  for (const o of obs) {
    const tid = effectiveTaxonId(o, branch);
    if (ancestors.has(tid)) {
      // Trace-only: find an obs whose ancestry contains this taxon ID, so the
      // demo can render "covered by X". The R algorithm doesn't track this
      // (it's set-based) — we surface it purely for human readability.
      let covering: RawObservation | null = null;
      for (const other of obs) {
        if (other.id === o.id) continue;
        if (parseAncestry(effectiveAncestry(other, branch)).includes(tid)) {
          covering = other;
          break;
        }
      }
      prunedByLeaf.push({
        obsId: o.id,
        reason: {
          kind: 'pruned-by-leaf',
          coveringTaxonId: covering ? effectiveTaxonId(covering, branch) : tid,
          coveringObsId: covering ? covering.id : o.id,
        },
        branch,
      });
    } else {
      leafObs.push(o);
    }
  }

  // Step 3 — dedup. Sort by `observedAt`, then by `id` to break ties so the
  // chosen "first" observation is deterministic when two share a timestamp.
  // R's `!duplicated()` keeps the row that appears first in the data frame;
  // our explicit sort makes the equivalent ordering reproducible.
  const sorted = [...leafObs].sort((a, b) => {
    if (a.observedAt !== b.observedAt) return a.observedAt < b.observedAt ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const firstByTaxon = new Map<TaxonId, RawObservation>();
  const deduped: RawObservation[] = [];
  const prunedDup: PrunedEntry[] = [];
  for (const o of sorted) {
    const tid = effectiveTaxonId(o, branch);
    const first = firstByTaxon.get(tid);
    if (first) {
      prunedDup.push({
        obsId: o.id,
        reason: { kind: 'duplicate-taxon', firstObsId: first.id },
        branch,
      });
    } else {
      firstByTaxon.set(tid, o);
      deduped.push(o);
    }
  }

  // Step 4 — score the survivors.
  const kept: ScoredObservation[] = [];
  let score = 0;
  for (const o of deduped) {
    const { points, source } = assignPoints(o, dataset);
    kept.push({
      obsId: o.id,
      taxonId: effectiveTaxonId(o, branch),
      points,
      source,
    });
    score += points;
  }

  return { score, kept, pruned: [...prunedByLeaf, ...prunedDup] };
}

/**
 * Run the algorithm twice over the same group of observations: once for the
 * `total` branch and once for the `verified` branch.
 *
 * The verified branch only sees observations that have a community taxon AND
 * a community-taxon ancestry resolved (the ancestry is fetched separately,
 * since iNat doesn't include it on the observation payload — see
 * {@link RawObservation.communityTaxonAncestry}). Excluded observations are
 * tagged with `no-community-taxon` so the demo can show why.
 *
 * R parity: the verified branch corresponds to `com_score` in
 * `league tab module.R:158-162` (per-player) and `:225-229` (team).
 */
function scoreGroup(
  obs: readonly RawObservation[],
  dataset: ScoringDataset
): ScoreBreakdown {
  const total = leafPruneAndDedup(obs, dataset, 'total');

  const verifiedExcluded: PrunedEntry[] = [];
  const verifiedInput: RawObservation[] = [];
  for (const o of obs) {
    if (o.communityTaxonId == null || o.communityTaxonAncestry == null) {
      verifiedExcluded.push({
        obsId: o.id,
        reason: { kind: 'no-community-taxon' },
        branch: 'verified',
      });
    } else {
      verifiedInput.push(o);
    }
  }
  const verified = leafPruneAndDedup(verifiedInput, dataset, 'verified');

  return {
    total: total.score,
    verified: verified.score,
    kept: total.kept,
    keptVerified: verified.kept,
    pruned: [...total.pruned, ...verifiedExcluded, ...verified.pruned],
  };
}

/**
 * Score every observation in the input set, producing per-user, per-team and
 * per-taxon breakdowns. Pure: same input always produces the same output, no
 * side effects, no IO.
 *
 * Per-team scores are computed over the UNION of the team's members'
 * observations — the algorithm re-runs leaf prune + dedup at the team level,
 * which means a team total is NOT the sum of its member totals (R reference:
 * `league tab module.R:220-221`, `team_dat`).
 *
 * Observations without a `teamId` still contribute to per-user and per-taxon
 * results; they are simply excluded from per-team aggregation.
 *
 * @param obs       Observations to score. Order doesn't matter.
 * @param dataset   Rarity-points lookup (see {@link ScoringDataset}).
 * @returns         A {@link ScoringResult} carrying the three views plus the
 *                  dataset version that produced them.
 */
export function scoreObservations(
  obs: readonly RawObservation[],
  dataset: ScoringDataset
): ScoringResult {
  const perUser = new Map<UserId, ScoreBreakdown>();
  const perTeam = new Map<TeamId, ScoreBreakdown>();
  const perTaxon = new Map<TaxonId, TaxonAggregate>();

  // Group by user and team independently. A single observation may end up in
  // both groupings (or in user-only if `teamId` is null).
  const byUser = new Map<UserId, RawObservation[]>();
  const byTeam = new Map<TeamId, RawObservation[]>();
  for (const o of obs) {
    let u = byUser.get(o.userId);
    if (!u) {
      u = [];
      byUser.set(o.userId, u);
    }
    u.push(o);
    if (o.teamId != null) {
      let t = byTeam.get(o.teamId);
      if (!t) {
        t = [];
        byTeam.set(o.teamId, t);
      }
      t.push(o);
    }
  }

  for (const [userId, userObs] of byUser) {
    perUser.set(userId, scoreGroup(userObs, dataset));
  }

  // Team aggregation also feeds the per-taxon view: a kept observation at the
  // team level is the canonical "this taxon scored for this team" entry.
  for (const [teamId, teamObs] of byTeam) {
    const breakdown = scoreGroup(teamObs, dataset);
    perTeam.set(teamId, breakdown);
    for (const k of breakdown.kept) {
      const agg = perTaxon.get(k.taxonId) ?? { count: 0, points: k.points };
      agg.count += 1;
      perTaxon.set(k.taxonId, agg);
    }
  }

  // Fall back to user-level kept observations for taxa belonging to teamless
  // observations — without this, those taxa would be missing from perTaxon
  // entirely.
  for (const [, breakdown] of perUser) {
    for (const k of breakdown.kept) {
      if (!perTaxon.has(k.taxonId)) {
        perTaxon.set(k.taxonId, { count: 1, points: k.points });
      }
    }
  }

  return {
    perUser,
    perTeam,
    perTaxon,
    datasetVersion: dataset.datasetVersion,
  };
}
