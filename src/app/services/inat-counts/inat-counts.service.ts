import { Injectable } from '@angular/core';
import { INAT_UMBRELLA_PROJECT_ID } from 'src/app/models/hub-stats';

const INAT_API = 'https://api.inaturalist.org/v1';

/** What iNaturalist can tell us about one participant. */
export interface UserCounts {
  records: number;
  species: number;
  /**
   * Records still waiting for an agreed ID. Undefined when that one call
   * failed — read it with `typeof x === 'number'`, never by truthiness, or
   * "we don't know" and "none left" become the same thing.
   */
  needsId?: number;
}

/**
 * The signed-in participant's own figures, straight from iNaturalist.
 *
 * FETCHED IN THE BROWSER, not cached server-side — the opposite call to the
 * hub figures (story 7.3), and deliberately so. A hub's figures are one
 * answer shared by everyone, so fetching them per viewer would multiply one
 * answer by the number of people looking. These are one answer per person,
 * read by that person, so there is no fan-out to amortise: two requests for
 * the one user looking at their own screen. iNaturalist sends
 * Access-Control-Allow-Origin: *, verified 2026-09-24.
 *
 * The filters match `inatListUrl` in models/hub-stats.ts exactly, which is
 * what makes the figure agree with the list it links to. See story 8.2.
 */
@Injectable({ providedIn: 'root' })
export class InatCountsService {
  private cached = new Map<string, UserCounts>();

  /**
   * Records and species for one participant, at research grade.
   *
   * The three calls are deliberately NOT equal. Records and species decide
   * whether the headline row can show iNat's figures at all, so a failure
   * there has to propagate and let the page fall back. The needs-ID tally
   * only decides whether one prompt appears, so it is allowed to fail on its
   * own rather than take the row's links down with it.
   *
   * @param {string} login - the user's iNat login, which is also their uid
   * @param {string} [year] - four-digit year, or all time
   * @return {Promise<UserCounts>} the figures
   * @throws when iNat is unreachable, or returns 422 for an unknown login
   */
  async countsForUser(login: string, year?: string): Promise<UserCounts> {
    const key = `${login}|${year ?? 'all'}`;
    const hit = this.cached.get(key);
    if (hit) return hit;

    const params = new URLSearchParams();
    params.set('project_id', String(INAT_UMBRELLA_PROJECT_ID));
    params.set('user_id', login);
    params.set('quality_grade', 'research');
    if (year) {
      params.set('d1', `${year}-01-01`);
      params.set('d2', `${year}-12-31`);
    }
    // The tally only; we never want the rows.
    params.set('per_page', '0');

    const waiting = new URLSearchParams(params);
    waiting.set('quality_grade', 'needs_id');

    const [records, species, needsId] = await Promise.all([
      this.total('observations', params),
      this.total('observations/species_counts', params),
      this.total('observations', waiting).catch((err) => {
        console.warn('[inat-counts] needs-ID tally unavailable', err);
        return undefined;
      }),
    ]);

    const counts = { records, species, needsId };
    this.cached.set(key, counts);
    return counts;
  }

  /** Drop the cache so a pull-to-refresh actually refetches. */
  invalidate(): void {
    this.cached.clear();
  }

  /**
   * Read `total_results` from one count endpoint.
   *
   * @param {string} path - endpoint path below /v1
   * @param {URLSearchParams} params - the filters
   * @return {Promise<number>} the count
   */
  private async total(path: string, params: URLSearchParams): Promise<number> {
    const res = await fetch(`${INAT_API}/${path}?${params.toString()}`);
    // 422 is the one worth naming: iNat returns it for a login it does not
    // recognise, which happens when someone renames their iNat account after
    // signing up here. The caller falls back to our own figures.
    if (!res.ok) {
      throw new Error(`[inat-counts] iNat HTTP ${res.status} for ${path}`);
    }
    const payload = await res.json() as { total_results?: number };
    return payload.total_results ?? 0;
  }
}
