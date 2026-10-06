import { Injectable } from '@angular/core';
import { ParticipantTotals, RebuildUserBadgesResult } from '../models/badges';
import { MOCK_BADGE_VALUES } from './mock-data';

/**
 * Stands in for BadgeService under `environment.isFake` (so, `npm start`).
 *
 * Set `MOCK_BADGE_STATE` in mock-data.ts to 'new' to see the brand-new
 * participant screen — the state that matters most, since it is what every
 * first-time visitor sees and the one the design works hardest to solve.
 */
@Injectable()
export class MockBadgeService {
  async getBadgeValues(): Promise<ParticipantTotals> {
    return { ...MOCK_BADGE_VALUES };
  }

  async rebuildAll(dryRun: boolean): Promise<RebuildUserBadgesResult> {
    // Empty report so the admin panel renders and runs without Firebase.
    return {
      dryRun,
      participants: 0,
      observations: 0,
      awarded: 0,
      tierSpread: {},
      sample: [],
    };
  }

  invalidate(): void {
    // Nothing to invalidate; the fixture is static.
  }
}
