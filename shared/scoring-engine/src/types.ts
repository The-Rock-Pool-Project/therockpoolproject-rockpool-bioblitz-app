/**
 * Shapes of inputs and outputs for the scoring engine. Pure types only — no
 * runtime code lives here. Engine consumers (Cloud Functions during sync,
 * Angular components in the demo page) depend only on these definitions.
 */

/** iNaturalist numeric taxon ID, e.g. 47201 for *Carcinus maenas*. */
export type TaxonId = number;

/** Application user identifier (Firebase UID in production). */
export type UserId = string;

/** Team identifier — Firestore document ID for the team. */
export type TeamId = string;

/** Observation identifier — Firestore document ID for the observation. */
export type ObsId = string;

/**
 * Rarity-points lookup the engine uses to convert taxon IDs into scores.
 *
 * Built from `rarity_scores2.1.csv` (38k rows, see `dataset.ts`). The dataset
 * is treated as immutable input — the engine never mutates it.
 */
export interface ScoringDataset {
  /** Map of `taxonId → points`. Points are 1-100 in `rarity_scores2.1`. */
  lookup: ReadonlyMap<TaxonId, number>;
  /**
   * Score awarded to taxa not present in `lookup`. **0** since 2026-10-08.
   *
   * It was 200: the R reference's deliberate out-of-range sentinel (the valid
   * range is 1-100) flagging unknown taxa for manual review. The client asked
   * for 0 instead, because a record nobody has identified was being shown as
   * the highest-scoring find on the screen and would never actually be worth
   * 200. That closes Outstanding Item 2 in
   * planning/scoring validation strategy.md and is a deliberate divergence
   * from app.R:440-460.
   *
   * To detect a fallback, read `source === "fallback"` on the scored
   * observation. Do NOT compare points against this value: 0 is a legitimate
   * total, where 200 could never be.
   *
   * Since 2026-11-10 this applies ONLY to records that have not reached
   * research grade. See {@link fallbackUnknownResearch}.
   */
  fallbackUnknown: number;
  /**
   * Score awarded to a research-grade record whose taxon is not in `lookup`.
   * **200**, restoring the R reference's out-of-range sentinel for the case
   * it was designed for.
   *
   * The October decision that set {@link fallbackUnknown} to 0 was taken on
   * the client's objection to "records with no IDs listed as 200 points".
   * That is a statement about UNIDENTIFIED records, and applying it to every
   * miss also zeroed the opposite case: a community-agreed species simply too
   * rare to appear in the rarity list, which is exactly what the sentinel is
   * for. The client confirmed the split on 2026-11-10: "Yes it should be 200
   * points now it's reached research grade".
   *
   * Selected per OBSERVATION, on {@link RawObservation.researchGrade}, not per
   * branch. A branch-keyed fallback would score one record 200 as verified and
   * 0 as potential, so actual would exceed potential on the league table.
   */
  fallbackUnknownResearch: number;
  /**
   * Free-form tag identifying the dataset version. We use `rarity_scores2.1`.
   * Stored on every {@link ScoringResult} so leaderboards can record which
   * dataset produced the score, and so a snapshot taken later can be matched
   * back to the exact rarity table that generated it.
   */
  datasetVersion: string;
}

/**
 * A single observation as the engine sees it. Each instance corresponds to
 * one record in iNaturalist (and one document in Firestore).
 */
export interface RawObservation {
  /** Observation identifier. Used as a stable trace key in the demo. */
  id: ObsId;
  /** The user who made the observation. */
  userId: UserId;
  /** Team the user belonged to at observation time, or null if unaffiliated. */
  teamId: TeamId | null;
  /** The author's own taxon identification (iNat `taxon.id`). */
  taxonId: TaxonId;
  /**
   * Slash-separated chain of parent taxon IDs from iNat, root → immediate
   * parent. Does NOT include the taxon itself. Example for Carcinus maenas:
   * `"48460/1/47120/372739/47158/184884/47208/71130/47195/471714/.../47200"`.
   */
  taxonAncestry: string;
  /**
   * iNat taxon rank for `taxonId`. Lowercase, e.g. `"species"`, `"subspecies"`,
   * `"variety"`, `"complex"`. Optional for backwards compatibility; when
   * omitted the parent-walk fallback for fine-rank taxa cannot fire and the
   * engine falls back to `fallbackUnknown` for misses.
   */
  taxonRank?: string;
  /**
   * Community-taxon ID — iNat's consensus identification. Null when fewer
   * than 2/3 of community identifiers agree (i.e. no consensus).
   */
  communityTaxonId: TaxonId | null;
  /**
   * Ancestry of the community taxon. Must be fetched separately because iNat
   * doesn't return it on the observation payload. Null means "we haven't
   * resolved it yet" — the engine treats this as exclude-from-verified
   * (tagged `no-community-taxon`).
   */
  communityTaxonAncestry: string | null;
  /**
   * iNat taxon rank for `communityTaxonId`. Same semantics as `taxonRank`.
   * Resolved alongside community ancestry from the iNat `/v1/taxa/{ids}`
   * batch endpoint and cached in `taxonAncestry/{id}` Firestore docs.
   */
  communityTaxonRank?: string;
  /**
   * Whether iNaturalist considers this record research grade.
   *
   * Read only when the taxon misses the rarity dataset, to choose between
   * {@link ScoringDataset.fallbackUnknownResearch} and
   * {@link ScoringDataset.fallbackUnknown}. Optional, and absent counts as
   * NOT research grade, so an observation document written before the field
   * existed cannot inflate itself to the 200 sentinel.
   */
  researchGrade?: boolean;
  /** ISO 8601 timestamp. Used as the stable-sort key during dedup. */
  observedAt: string;
}

/**
 * Why an observation was dropped from a scoring branch. The demo UI renders
 * each reason as human-readable text alongside the original observation.
 */
export type PruneReason =
  /** A more specific obs covered this one (its taxon is in another's ancestry). */
  | { kind: 'pruned-by-leaf'; coveringTaxonId: TaxonId; coveringObsId: ObsId }
  /** Same taxon was already counted earlier in the group's observation list. */
  | { kind: 'duplicate-taxon'; firstObsId: ObsId }
  /** Verified-branch only: the observation lacks a community taxon or its ancestry. */
  | { kind: 'no-community-taxon' };

/**
 * Where the points value on a kept observation came from. Maps directly to
 * the three-branch logic in `app.R:453-459` — see {@link assignPoints} in
 * `engine.ts`.
 */
export type ScoreSource =
  /** Author's `taxon_id` looked up in the dataset. */
  | 'taxon'
  /**
   * `community_taxon_id` looked up in the dataset (overrides author).
   * Wins over `taxon` whenever both would resolve.
   */
  | 'communityTaxon'
  /**
   * Community taxon was a subspecies / variety / complex not in the dataset;
   * the immediate parent (last id in `communityTaxonAncestry`) hit the
   * dataset and supplied the points.
   */
  | 'communityTaxonParent'
  /**
   * Author taxon was a subspecies / variety / complex not in the dataset;
   * the immediate parent (last id in `taxonAncestry`) hit the dataset and
   * supplied the points.
   */
  | 'taxonParent'
  /** Neither id (nor parent for fine-rank taxa) was in the dataset — `fallbackUnknown` was applied. */
  | 'fallback';

/**
 * An observation that survived prune + dedup and contributed to the score.
 * The `taxonId` here is the *effective* taxon for the branch this came from
 * (author taxon for total, community taxon for verified).
 */
export interface ScoredObservation {
  obsId: ObsId;
  taxonId: TaxonId;
  points: number;
  source: ScoreSource;
}

/**
 * Which scoring branch a result belongs to.
 *
 *   - `total`    — all observations, scored on author's `taxon_id`.
 *   - `verified` — only obs with a community taxon, scored on `community_taxon_id`.
 */
export type ScoreBranch = 'total' | 'verified';

/**
 * One pruned observation with the reason and which branch dropped it. An
 * observation may appear here twice (once per branch) if it was pruned in
 * both — e.g. duplicate at total and pruned-by-leaf at verified.
 */
export interface PrunedEntry {
  obsId: ObsId;
  reason: PruneReason;
  branch: ScoreBranch;
}

/**
 * Score breakdown for a single user or team.
 *
 * `total` and `verified` both run the same prune + dedup algorithm; they
 * differ only in WHICH ID column they operate on (author vs community taxon).
 * `total` will always be ≥ `verified` because verified excludes any obs
 * lacking a community taxon.
 */
export interface ScoreBreakdown {
  /** Sum of points across `kept`. Includes obs without a community taxon. */
  total: number;
  /** Sum of points across `keptVerified`. Excludes obs without a community taxon. */
  verified: number;
  /** Survivors of the total branch — author-taxon-driven. */
  kept: ScoredObservation[];
  /** Survivors of the verified branch — community-taxon-driven. */
  keptVerified: ScoredObservation[];
  /** Every dropped observation, tagged with reason and branch. */
  pruned: PrunedEntry[];
}

/** Aggregate stats for a single taxon across the scored observation set. */
export interface TaxonAggregate {
  /** How many distinct kept observations counted this taxon. */
  count: number;
  /** Points awarded — the per-obs value, identical for every count. */
  points: number;
}

/**
 * Top-level result of a scoring run. Three independent views over the same
 * observation set:
 *
 *   - `perUser` — every user's individual score (no team aggregation).
 *   - `perTeam` — team scores. NOT the sum of member scores: prune + dedup
 *                 are re-run across the union of all members' observations,
 *                 so a team can score lower than the sum of its members when
 *                 different members recorded the same taxon.
 *   - `perTaxon` — per-taxon counts and points across the whole input.
 *
 * `datasetVersion` mirrors the input dataset so consumers can record which
 * rarity table produced the result.
 */
export interface ScoringResult {
  perUser: Map<UserId, ScoreBreakdown>;
  perTeam: Map<TeamId, ScoreBreakdown>;
  perTaxon: Map<TaxonId, TaxonAggregate>;
  datasetVersion: string;
}
