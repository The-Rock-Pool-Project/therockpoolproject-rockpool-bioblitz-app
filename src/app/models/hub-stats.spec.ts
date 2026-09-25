import { inatListUrl } from './hub-stats';

/**
 * The iNaturalist link behind each figure, story 7.3.
 *
 * Every case here is the twin of one in functions/test/hubInatCounts.test.ts.
 * The figure comes from the API query built there; the link comes from the
 * URL built here. If the two filter sets drift apart, the app shows a number
 * next to a list that contradicts it — which is the single failure the client
 * asked us to design out, and the one thing neither compiler can catch, since
 * the app and the functions are separate TypeScript projects.
 *
 * So: change a filter in one place, change it in both, and keep both sets of
 * expectations identical.
 */

const query = (url: string) => url.split('?')[1];

describe('inatListUrl', () => {
  it('points at the observations page on the website, not the API', () => {
    expect(inatListUrl({ placeId: 222166 }).startsWith(
      'https://www.inaturalist.org/observations?',
    )).toBe(true);
  });

  it('filters by project, place and research grade', () => {
    // Twin of "filters by project, place and research grade, and asks for no
    // rows" — identical but for per_page, which a human-facing page omits.
    expect(query(inatListUrl({ placeId: 222166 }))).toBe(
      'project_id=220230&place_id=222166&quality_grade=research',
    );
  });

  it('adds a whole-year window for a year', () => {
    expect(query(inatListUrl({ placeId: 222166, year: '2025' }))).toBe(
      'project_id=220230&place_id=222166&quality_grade=research&d1=2025-01-01&d2=2025-12-31',
    );
  });

  it('filters by user, for the personal row', () => {
    expect(query(inatListUrl({ userId: 'kimbog' }))).toBe(
      'project_id=220230&user_id=kimbog&quality_grade=research',
    );
  });

  it('combines place, user and year', () => {
    expect(query(inatListUrl({ placeId: 1, userId: 'a', year: '2026' }))).toBe(
      'project_id=220230&place_id=1&user_id=a&quality_grade=research&d1=2026-01-01&d2=2026-12-31',
    );
  });

  it('omits place and user rather than sending empty values', () => {
    // An empty place_id would widen the link to the whole project, so the
    // figure would be one hub's and the list would be everyone's.
    const q = query(inatListUrl({}));
    expect(q.includes('place_id')).toBe(false);
    expect(q.includes('user_id')).toBe(false);
  });

  it('switches to the species list, which is what the species figure counts', () => {
    expect(query(inatListUrl({ placeId: 222166, species: true }))).toBe(
      'project_id=220230&place_id=222166&quality_grade=research&view=species',
    );
  });
});
