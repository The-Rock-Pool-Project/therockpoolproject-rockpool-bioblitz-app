/**
 * Per-hub rollups written by `rebuildHubStats` and refreshed after each event
 * sync. One doc per hub; filters are applied client-side.
 *
 * Server-side shape: functions/src/hubStats.ts.
 */

/** A hub's most-recorded species for a period. */
export interface HubTopSpecies {
  taxonId: number;
  commonName: string;
  count: number;
  /**
   * Per-observation rarity. Optional: documents written before story 7.3
   * have no score on the top species, and the page hides the pill rather
   * than printing "0 pts" over a species that simply predates the field.
   */
  score?: number;
  /** iNat taxon photo, usually a `square` (75px) variant. May be absent. */
  imageUrl: string | null;
}

/**
 * A hub's rarest find for a period: the taxon with the highest
 * per-observation score (see TaxonAggregate in functions/src/scoring/types.ts).
 */
export interface HubRarestSpecies {
  taxonId: number;
  commonName: string;
  score: number;
  /** iNat taxon photo, usually a `square` (75px) variant. May be absent. */
  imageUrl: string | null;
}

/**
 * A hub's figures for one period (all-time or one year). Species highlights
 * live here so they change with the period filter.
 */
export interface HubTotals {
  events: number;
  observations: number;
  /**
   * Distinct species across the hub's events. Never sum across hubs or
   * periods; the union is only valid at the level it was computed.
   */
  species: number;
  participants: number;
  score: number;
  /** Most recorded in this period, or null when the hub has no records. */
  topSpecies: HubTopSpecies | null;
  /** Rarest find in this period, or null when the hub has no records. */
  rarestSpecies: HubRarestSpecies | null;
}

/**
 * The three figures iNaturalist gives us for a hub, at research grade.
 *
 * These REPLACE the computed equivalents on the page wherever they exist.
 * The page links each one to the matching iNat list, and only a figure that
 * came from the same query as the link is guaranteed to match it. See
 * planning/story 7.3.md; server side, functions/src/hubInatCounts.ts.
 */
export interface InatCounts {
  records: number;
  species: number;
  people: number;
  /**
   * Records still waiting for an agreed ID.
   *
   * OPTIONAL, and it must be read with `typeof x === 'number'`, never by
   * truthiness: a hub doc written before this field existed has no value,
   * and 0 means something entirely different — every record here has an
   * agreed ID. One hides the prompt, the other is worth celebrating.
   *
   * Paired by hand with HubCounts in functions/src/hubInatCounts.ts. Neither
   * compiler sees the other, so they drift silently; change both.
   */
  needsId?: number;
}

/** The `inat` block on a hub doc, refreshed hourly. */
export interface HubInatBlock {
  placeId: number;
  totals: InatCounts;
  /** Keyed by four-digit year. */
  byYear: Record<string, InatCounts>;
  /** Firestore Timestamp; only read to show how fresh the figures are. */
  fetchedAt?: { toMillis?: () => number } | null;
}

export interface HubStats {
  hubId: string;
  hubName: string;
  totals: HubTotals;
  /** Keyed by four-digit year, e.g. `{ '2025': {...}, '2026': {...} }`. */
  byYear: Record<string, HubTotals>;
  /**
   * Umbrella events not attributed to any hub. Whole-corpus figure, repeated
   * on every hub doc so the page can show that totals are partial.
   */
  unattributedEvents: number;
  /**
   * iNaturalist's own figures. Null when the hub has no place id, or its
   * place id is wrong, or the hourly refresh has not run yet — in which case
   * the page falls back to the computed totals WITHOUT links, because an
   * unlinked figure that differs slightly is survivable and a linked one
   * that disagrees with what it opens is not.
   */
  inat: HubInatBlock | null;
}

/** The iNaturalist project every figure and link is scoped to. */
export const INAT_UMBRELLA_PROJECT_ID = 220230;

/** Mirrors InatQualityGrade in functions/src/hubInatCounts.ts. */
export type InatQualityGrade = 'research' | 'needs_id';

export interface InatListOpts {
  /** A hub's `inatPlaceId`. */
  placeId?: number;
  /** An iNat login, which is also our Firebase uid. */
  userId?: string;
  /** Four-digit year. Omit for all time. */
  year?: string;
  /** The species list rather than the records list. */
  species?: boolean;
  /** Defaults to research, the grade every headline figure counts. */
  grade?: InatQualityGrade;
  /**
   * Open iNat's Identify tool rather than the observations list.
   *
   * NOT a filter — it swaps the path and touches no parameter, which is why
   * it cannot put this builder out of step with the server's query builder.
   */
  identify?: boolean;
}

/**
 * The iNaturalist website URL behind a figure.
 *
 * MUST stay in step with `buildCountQuery` in functions/src/hubInatCounts.ts,
 * which builds the API query the figure itself comes from. The two live in
 * separate TypeScript projects that cannot import each other, so the filter
 * cases are asserted identically in both test suites — that is what stops
 * them drifting apart and putting a number beside a list that contradicts it.
 *
 * @param {InatListOpts} opts - what to show
 * @return {string} an absolute inaturalist.org URL
 */
export function inatListUrl(opts: InatListOpts): string {
  const params = new URLSearchParams();
  params.set('project_id', String(INAT_UMBRELLA_PROJECT_ID));
  if (opts.placeId) params.set('place_id', String(opts.placeId));
  if (opts.userId) params.set('user_id', opts.userId);
  params.set('quality_grade', opts.grade ?? 'research');
  if (opts.year) {
    params.set('d1', `${opts.year}-01-01`);
    params.set('d2', `${opts.year}-12-31`);
  }
  // The Identify tool has no species view, so asking for one there would put
  // a parameter in the URL that does nothing.
  if (opts.species && !opts.identify) params.set('view', 'species');
  const path = opts.identify ? 'observations/identify' : 'observations';
  return `https://www.inaturalist.org/${path}?${params.toString()}`;
}

/** Why an event counts toward no hub. Each has its own fix; see the server. */
export type UnattributedReason = 'noPlace' | 'unclaimedPlace' | 'conflict';

/** What the `rebuildHubStats` callable returns. Server: functions/src/hubStats.ts. */
export interface RebuildHubStatsResult {
  dryRun: boolean;
  hubs: number;
  eventsAttributed: number;
  eventsUnattributed: number;
  attribution: Array<{ slug: string; hubId: string }>;
  unattributed: Record<UnattributedReason, string[]>;
  /** Places no hub carries, most events first: the inatPlaceId worklist. */
  unclaimedPlaces: Array<{ placeId: number; name: string; events: number }>;
  /** Places carried by more than one hub — a config error. */
  conflicts: Array<{ placeId: number; hubIds: string[]; events: number }>;
  /** eventHubs docs removed (or that would be, on a dry run). */
  staleRemoved: number;
}

/** What the `refreshHubCounts` callable returns. Server: functions/src/hubInatCounts.ts. */
export interface RefreshHubCountsResult {
  hubsRefreshed: number;
  hubsSkipped: number;
  hubsFailed: number;
  failures: Array<{ hubId: string; error: string }>;
  requests: number;
}
