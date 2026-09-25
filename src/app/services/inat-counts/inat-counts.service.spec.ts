import { InatCountsService } from './inat-counts.service';

/**
 * The participant's own figures from iNaturalist, story 8.2.
 *
 * Worth testing because every failure here is silent by design: the page
 * falls back to our own numbers rather than breaking, so a service that
 * quietly returned nonsense would look exactly like one that worked.
 */

describe('InatCountsService', () => {
  let service: InatCountsService;
  let calls: string[];

  const respond = (bodies: Array<{ ok: boolean; status?: number; total?: number }>) => {
    let i = 0;
    spyOn(window, 'fetch').and.callFake((url: RequestInfo | URL) => {
      calls.push(String(url));
      const b = bodies[Math.min(i++, bodies.length - 1)];
      return Promise.resolve({
        ok: b.ok,
        status: b.status ?? (b.ok ? 200 : 422),
        json: () => Promise.resolve({ total_results: b.total }),
      } as Response);
    });
  };

  beforeEach(() => {
    service = new InatCountsService();
    calls = [];
  });

  it('asks for this user at research grade, and for no rows', async () => {
    respond([{ ok: true, total: 268 }, { ok: true, total: 94 }]);
    await service.countsForUser('kimbog');

    expect(calls.length).toBe(2);
    for (const url of calls) {
      expect(url).toContain('project_id=220230');
      expect(url).toContain('user_id=kimbog');
      expect(url).toContain('quality_grade=research');
      expect(url).toContain('per_page=0');
    }
    // Records from /observations, species from the species_counts endpoint.
    expect(calls[0]).toContain('/observations?');
    expect(calls[1]).toContain('/observations/species_counts?');
  });

  it('returns the totals', async () => {
    respond([{ ok: true, total: 268 }, { ok: true, total: 94 }]);
    expect(await service.countsForUser('kimbog')).toEqual({ records: 268, species: 94 });
  });

  it('adds a whole-year window for a year', async () => {
    respond([{ ok: true, total: 5 }, { ok: true, total: 3 }]);
    await service.countsForUser('kimbog', '2025');
    expect(calls[0]).toContain('d1=2025-01-01');
    expect(calls[0]).toContain('d2=2025-12-31');
  });

  it('THROWS on a 422, which is what an unknown login returns', async () => {
    // Someone who renamed their iNat account after signing up here. The page
    // catches this and falls back to our own figures.
    respond([{ ok: false, status: 422 }]);
    await expectAsync(service.countsForUser('renamed-since')).toBeRejected();
  });

  it('throws when iNat is unreachable', async () => {
    spyOn(window, 'fetch').and.returnValue(Promise.reject(new Error('offline')));
    await expectAsync(service.countsForUser('kimbog')).toBeRejected();
  });

  it('caches per user and period, and invalidate() clears it', async () => {
    respond([{ ok: true, total: 268 }, { ok: true, total: 94 }]);
    await service.countsForUser('kimbog');
    await service.countsForUser('kimbog');
    expect(calls.length).toBe(2);

    await service.countsForUser('kimbog', '2025');
    expect(calls.length).toBe(4);

    service.invalidate();
    await service.countsForUser('kimbog');
    expect(calls.length).toBe(6);
  });
});
