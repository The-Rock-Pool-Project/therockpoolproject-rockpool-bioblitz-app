/**
 * Per-hub rollups written by the `rebuildHubStats` callable and refreshed
 * incrementally at the end of each event sync. One document per hub, so the
 * hubs page reads ~10 docs and applies every filter client-side.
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
 * PER-OBSERVATION score. Scoring stores rarity per observation rather than
 * cumulatively (see TaxonAggregate in functions/src/scoring/types.ts), which
 * is why the top score is the rarest species and not just the commonest one.
 */
export interface HubRarestSpecies {
  taxonId: number;
  commonName: string;
  score: number;
  /** iNat taxon photo, usually a `square` (75px) variant. May be absent. */
  imageUrl: string | null;
}

/**
 * The figures reported for a hub over one period — all-time, or one year.
 *
 * Species highlights live here rather than at the document root so that
 * changing the period filter changes the species shown along with the
 * numbers; an all-time species beside 2025 totals would contradict them.
 */
export interface HubTotals {
  events: number;
  observations: number;
  /**
   * DISTINCT species. Unioned across the hub's events server-side — a species
   * recorded at three of a hub's events counts once. Never sum these across
   * hubs or periods to get a wider total; the union is only correct at the
   * level it was computed.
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
   * Events in the umbrella that could not be attributed to any hub. A
   * whole-corpus figure repeated on every hub doc, so the page can be honest
   * that its totals are partial.
   */
  unattributedEvents: number;
  /**
   * National bioblitz and community festival events, which count toward no
   * hub by policy. Kept separate from `unattributedEvents`: "we could not
   * work out which hub" and "this deliberately counts toward nobody" are
   * different statements and the page makes both.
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
