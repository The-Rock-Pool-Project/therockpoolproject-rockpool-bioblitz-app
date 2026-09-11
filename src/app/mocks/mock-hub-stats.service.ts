import { Injectable } from '@angular/core';
import { HubStats } from '../models/hub-stats';
import { MOCK_HUB_STATS } from './mock-data';

/**
 * Stands in for HubStatsService under `environment.isFake` (so, `npm start`).
 *
 * The fixture is not just "some numbers" — it is shaped to put the hubs page
 * under the conditions that break layouts, so the design can be judged
 * locally without a populated Firestore. See MOCK_HUB_STATS.
 */
@Injectable()
export class MockHubStatsService {
  async getHubStats(): Promise<HubStats[]> {
    // Cloned so a component mutating a row cannot corrupt the fixture for the
    // next navigation — the real service returns fresh objects per fetch.
    return MOCK_HUB_STATS.map((hub) => ({
      ...hub,
      totals: { ...hub.totals },
      byYear: Object.fromEntries(
        Object.entries(hub.byYear).map(([year, t]) => [year, { ...t }]),
      ),
    }));
  }

  invalidate(): void {
    // Nothing to invalidate; the fixture is static.
  }
}
