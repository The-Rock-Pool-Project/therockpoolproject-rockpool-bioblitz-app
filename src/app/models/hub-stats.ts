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
  /**
   * National bioblitz and community festival events, which count toward no
   * hub by policy. Shown separately from `unattributedEvents`.
   */
  excludedEvents: number;
}

/** What the `rebuildHubStats` callable returns. Server shape: functions/src/hubStats.ts. */
export interface RebuildHubStatsResult {
  dryRun: boolean;
  hubs: number;
  eventsAttributed: number;
  eventsUnattributed: number;
  eventsExcluded: number;
  excluded: string[];
  unclaimedPlaces: Array<{ placeId: number; name: string; events: number }>;
  bySource: Record<string, number>;
  attribution: Array<{ slug: string; hubId: string; source: string }>;
  unattributed: string[];
  participantCheck: {
    testable: number;
    agreed: number;
    agreementRate: number | null;
    disagreements: Array<{
      slug: string; resolvedHubId: string; resolvedSource: string;
      participantHubId: string; share: number; declaring: number;
    }>;
    attributedByParticipants: Array<{
      slug: string; hubId: string; share: number; margin: number; declaring: number;
    }>;
    multiHubSuppressed: Array<{ slug: string; wouldHaveBeen: string; share: number }>;
  };
}
