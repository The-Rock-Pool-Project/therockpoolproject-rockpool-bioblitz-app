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

function parseAncestry(anc: string | null | undefined): TaxonId[] {
  if (!anc) return [];
  const out: TaxonId[] = [];
  for (const part of anc.split('/')) {
    const n = Number(part);
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

function effectiveTaxonId(obs: RawObservation, branch: ScoreBranch): TaxonId {
  return branch === 'verified' ? (obs.communityTaxonId as TaxonId) : obs.taxonId;
}

function effectiveAncestry(obs: RawObservation, branch: ScoreBranch): string {
  return branch === 'verified'
    ? (obs.communityTaxonAncestry as string)
    : obs.taxonAncestry;
}

function assignPoints(
  obs: RawObservation,
  dataset: ScoringDataset
): { points: number; source: ScoreSource } {
  if (obs.communityTaxonId != null) {
    const p = dataset.lookup.get(obs.communityTaxonId);
    if (p != null) return { points: p, source: 'communityTaxon' };
  }
  const p = dataset.lookup.get(obs.taxonId);
  if (p != null) return { points: p, source: 'taxon' };
  return { points: dataset.fallbackUnknown, source: 'fallback' };
}

// Direct port of league tab module.R:147-162 — leaf prune then dedup.
function leafPruneAndDedup(
  obs: readonly RawObservation[],
  dataset: ScoringDataset,
  branch: ScoreBranch
): { score: number; kept: ScoredObservation[]; pruned: PrunedEntry[] } {
  const ancestors = new Set<TaxonId>();
  for (const o of obs) {
    for (const id of parseAncestry(effectiveAncestry(o, branch))) {
      ancestors.add(id);
    }
  }

  const leafObs: RawObservation[] = [];
  const prunedByLeaf: PrunedEntry[] = [];
  for (const o of obs) {
    const tid = effectiveTaxonId(o, branch);
    if (ancestors.has(tid)) {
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

  // Stable sort by observedAt, then by obsId for deterministic dedup across ties.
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

export function scoreObservations(
  obs: readonly RawObservation[],
  dataset: ScoringDataset
): ScoringResult {
  const perUser = new Map<UserId, ScoreBreakdown>();
  const perTeam = new Map<TeamId, ScoreBreakdown>();
  const perTaxon = new Map<TaxonId, TaxonAggregate>();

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

  for (const [teamId, teamObs] of byTeam) {
    const breakdown = scoreGroup(teamObs, dataset);
    perTeam.set(teamId, breakdown);
    for (const k of breakdown.kept) {
      const agg = perTaxon.get(k.taxonId) ?? { count: 0, points: k.points };
      agg.count += 1;
      perTaxon.set(k.taxonId, agg);
    }
  }

  // If an obs has no team, still reflect it in perTaxon via user-level kept set.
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
