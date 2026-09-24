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
}

/** What the `rebuildHubStats` callable returns. Server shape: functions/src/hubStats.ts. */
/** Why an event counts toward no hub. Each has its own fix; see the server. */
export type UnattributedReason = 'noPlace' | 'unclaimedPlace' | 'conflict';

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
