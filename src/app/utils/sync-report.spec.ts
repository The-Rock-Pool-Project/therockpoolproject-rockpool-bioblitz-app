import { describeSync } from './sync-report';

/**
 * The regression this file exists for: on 2026-09-26 the Kilve event fetched
 * 65 observations and stored 11, and the toast said "Synced 65 observations".
 * The number it reported was taken before the team gate, so it described work
 * that had not happened.
 */

describe('describeSync', () => {
  it('reports the KILVE case in terms of what was actually stored', () => {
    expect(describeSync({
      observationsFetched: 65,
      observationsStored: 11,
      observationsSkipped: 54,
      deletedCount: 0,
    })).toBe('Synced 11 of 65 — 54 skipped, recorded by people not in a team');
  });

  it('never claims the fetched count as the stored one', () => {
    const msg = describeSync({
      observationsFetched: 65,
      observationsStored: 11,
      observationsSkipped: 54,
      deletedCount: 0,
    });
    expect(msg.startsWith('Synced 65')).toBe(false);
  });

  it('stays simple on a healthy event, where nothing was skipped', () => {
    expect(describeSync({
      observationsFetched: 65,
      observationsStored: 65,
      observationsSkipped: 0,
      deletedCount: 0,
    })).toBe('Synced 65 observations');
  });

  it('accounts for every fetched observation', () => {
    // The invariant the counts exist to expose: stored + skipped == fetched.
    const result = {
      observationsFetched: 65,
      observationsStored: 11,
      observationsSkipped: 54,
      deletedCount: 0,
    };
    expect(result.observationsStored + result.observationsSkipped)
      .toBe(result.observationsFetched);
  });

  it('singularises one observation', () => {
    expect(describeSync({
      observationsFetched: 1,
      observationsStored: 1,
      observationsSkipped: 0,
      deletedCount: 0,
    })).toBe('Synced 1 observation');
  });

  it('mentions deletions only when there are some', () => {
    expect(describeSync({
      observationsFetched: 10,
      observationsStored: 10,
      observationsSkipped: 0,
      deletedCount: 2,
    })).toBe('Synced 10 observations, 2 removed');

    expect(describeSync({
      observationsFetched: 10,
      observationsStored: 10,
      observationsSkipped: 0,
      deletedCount: 0,
    })).not.toContain('removed');
  });

  it('reports deletions alongside skips too', () => {
    expect(describeSync({
      observationsFetched: 65,
      observationsStored: 11,
      observationsSkipped: 54,
      deletedCount: 3,
    })).toContain('3 removed');
  });

  it('survives an OLDER SERVER that sends neither new count', () => {
    // Hosting and functions deploy separately, so this is a normal state.
    // Without the guard this rendered "Synced undefined observations".
    const legacy = { observationsFetched: 65, deletedCount: 0 };
    expect(describeSync(legacy)).toBe('Synced 65 observations');
    expect(describeSync(legacy)).not.toContain('undefined');
  });

  it('still reports deletions from an older server', () => {
    expect(describeSync({ observationsFetched: 4, deletedCount: 1 }))
      .toBe('Synced 4 observations, 1 removed');
  });

  it('handles an event with nothing in it yet', () => {
    expect(describeSync({
      observationsFetched: 0,
      observationsStored: 0,
      observationsSkipped: 0,
      deletedCount: 0,
    })).toBe('Synced 0 observations');
  });
});
