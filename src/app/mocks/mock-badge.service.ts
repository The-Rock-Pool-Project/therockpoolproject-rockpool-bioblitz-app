import { Injectable } from '@angular/core';
import { BadgeValues } from '../models/badges';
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
  async getBadgeValues(): Promise<BadgeValues> {
    return { ...MOCK_BADGE_VALUES };
  }

  invalidate(): void {
    // Nothing to invalidate; the fixture is static.
  }
}
