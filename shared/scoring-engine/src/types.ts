export type TaxonId = number;
export type UserId = string;
export type TeamId = string;
export type ObsId = string;

export interface ScoringDataset {
  lookup: ReadonlyMap<TaxonId, number>;
  fallbackUnknown: number;
  datasetVersion: string;
}

export interface RawObservation {
  id: ObsId;
  userId: UserId;
  teamId: TeamId | null;
  taxonId: TaxonId;
  taxonAncestry: string;
  communityTaxonId: TaxonId | null;
  communityTaxonAncestry: string | null;
  observedAt: string;
}

export type PruneReason =
  | { kind: 'pruned-by-leaf'; coveringTaxonId: TaxonId; coveringObsId: ObsId }
  | { kind: 'duplicate-taxon'; firstObsId: ObsId }
  | { kind: 'no-community-taxon' };

export type ScoreSource = 'taxon' | 'communityTaxon' | 'fallback';

export interface ScoredObservation {
  obsId: ObsId;
  taxonId: TaxonId;
  points: number;
  source: ScoreSource;
}

export type ScoreBranch = 'total' | 'verified';

export interface PrunedEntry {
  obsId: ObsId;
  reason: PruneReason;
  branch: ScoreBranch;
}

export interface ScoreBreakdown {
  total: number;
  verified: number;
  kept: ScoredObservation[];
  keptVerified: ScoredObservation[];
  pruned: PrunedEntry[];
}

export interface TaxonAggregate {
  count: number;
  points: number;
}

export interface ScoringResult {
  perUser: Map<UserId, ScoreBreakdown>;
  perTeam: Map<TeamId, ScoreBreakdown>;
  perTaxon: Map<TaxonId, TaxonAggregate>;
  datasetVersion: string;
}
