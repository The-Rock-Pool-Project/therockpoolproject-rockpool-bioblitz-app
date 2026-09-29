import { Injectable } from '@angular/core';
import { UserCounts } from '../services/inat-counts/inat-counts.service';

/**
 * Stands in for InatCountsService under `environment.isFake` (`npm start`),
 * so the achievements page needs no network in dev.
 *
 * The figures are a little HIGHER than the badge fixture's records and
 * species, which is the real relationship: iNaturalist counts everything the
 * participant recorded in the umbrella project, while our own figures only
 * cover events we have synced.
 */
@Injectable()
export class MockInatCountsService {
  async countsForUser(_login: string, _year?: string): Promise<UserCounts> {
    return { records: 268, species: 94, needsId: 31 };
  }

  invalidate(): void {
    // Nothing to invalidate; the fixture is static.
  }
}
