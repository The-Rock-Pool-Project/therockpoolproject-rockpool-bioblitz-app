import { Injectable } from '@angular/core';
import {
  HubStats,
  RebuildHubStatsResult,
  RefreshHubCountsResult,
} from '../models/hub-stats';
import { MOCK_HUB_STATS } from './mock-data';

/**
 * Stands in for HubStatsService under `environment.isFake` (`npm start`).
 * See MOCK_HUB_STATS for the fixture's edge cases.
 */
@Injectable()
export class MockHubStatsService {
  async getHubStats(): Promise<HubStats[]> {
    // Cloned so a component mutating a row can't corrupt the fixture.
    return MOCK_HUB_STATS.map((hub) => ({
      ...hub,
      totals: { ...hub.totals },
      byYear: Object.fromEntries(
        Object.entries(hub.byYear).map(([year, t]) => [year, { ...t }]),
      ),
    }));
  }

  async rebuild(dryRun: boolean): Promise<RebuildHubStatsResult> {
    // Empty report so the admin rebuild panel works without Firebase.
    return {
      dryRun,
      hubs: MOCK_HUB_STATS.length,
      eventsAttributed: 0,
      eventsUnattributed: 0,
      attribution: [],
      unattributed: { noPlace: [], unclaimedPlace: [], conflict: [] },
      unclaimedPlaces: [],
      conflicts: [],
      staleRemoved: 0,
    };
  }

  async refreshCounts(): Promise<RefreshHubCountsResult> {
    // The fixture is static; report a no-op so the admin panel works offline.
    return { hubsRefreshed: 0, hubsSkipped: 0, hubsFailed: 0, failures: [], requests: 0 };
  }

  invalidate(): void {
    // Nothing to invalidate; the fixture is static.
  }
}
