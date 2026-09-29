import {
  SYNC_GRACE_MS,
  canStillJoinTeam,
  teamJoinDeadline,
  teamState,
} from './team-membership';

/**
 * The first client specs in this repo.
 *
 * Both of these guard a boundary that fails silently. `teamState` conflating
 * "not loaded" with "no team" shows a false prompt on every page load;
 * `canStillJoinTeam` being too tight hides the prompt while joining a team
 * would still have worked. Neither would throw, and neither is visible in a
 * screenshot taken at the wrong moment.
 */

describe('teamState', () => {
  it('is LOADING for undefined, which is not the same as having no team', () => {
    // The BehaviorSubject is seeded undefined, so a plain `!team` check fires
    // here — on every single page load, before the fetch resolves.
    expect(teamState(undefined)).toBe('loading');
  });

  it('is NONE only for an explicit null', () => {
    expect(teamState(null)).toBe('none');
  });

  it('is HAS for a team object', () => {
    expect(teamState({ code: '1234', teamName: 'Chardy\'s Angels' })).toBe('has');
  });

  it('treats a falsy-but-present value as a team rather than guessing', () => {
    // Defensive: currentTeam is typed `any`, so this is reachable. Better to
    // show a wrong team name than to tell someone they have no team.
    expect(teamState('')).toBe('has');
    expect(teamState(0)).toBe('has');
  });
});

describe('teamJoinDeadline', () => {
  const end = new Date('2026-09-26T14:30:00+01:00');

  it('runs to the end of the sync grace, not the end of the event', () => {
    const deadline = teamJoinDeadline(end, undefined);
    expect(deadline?.getTime()).toBe(end.getTime() + SYNC_GRACE_MS);
  });

  it('takes the LATER of the sync grace and an extended verification window', () => {
    const late = new Date('2026-10-20T00:00:00Z');
    expect(teamJoinDeadline(end, late)?.getTime()).toBe(late.getTime());
  });

  it('ignores a verification window that closes before the sync does', () => {
    // The usual case: obsEndTime is start+4d, which lands inside the grace.
    const early = new Date('2026-09-30T00:00:00+01:00');
    expect(teamJoinDeadline(end, early)?.getTime()).toBe(end.getTime() + SYNC_GRACE_MS);
  });

  it('is undefined when the event has no usable timing', () => {
    expect(teamJoinDeadline(undefined, undefined)).toBeUndefined();
  });
});

describe('canStillJoinTeam', () => {
  // The real Kilve event: ended 26 Sept 14:30 BST, verification window
  // (start + 4 days, floored to midnight) closed 30 Sept 00:00 BST, sync
  // stopped 1 Oct 14:30 BST.
  const end = new Date('2026-09-26T14:30:00+01:00');
  const obsEnd = new Date('2026-09-30T00:00:00+01:00');

  it('is open during the event', () => {
    expect(canStillJoinTeam(new Date('2026-09-26T13:30:00+01:00'), end, obsEnd)).toBe(true);
  });

  it('IS OPEN in the gap the old cutoff missed', () => {
    // 29 Sept — the day this bug was reported. The page's `canJoin` was about
    // to expire at 30 Sept 00:00 while the sync ran until 1 Oct 14:30, so for
    // 38 hours joining a team still worked and the UI hid the button.
    expect(canStillJoinTeam(new Date('2026-09-30T12:00:00+01:00'), end, obsEnd)).toBe(true);
  });

  it('closes once the event has gone dormant and is never re-read', () => {
    expect(canStillJoinTeam(new Date('2026-10-01T15:00:00+01:00'), end, obsEnd)).toBe(false);
  });

  it('is open exactly ON the deadline, not a millisecond before', () => {
    const deadline = teamJoinDeadline(end, obsEnd) as Date;
    expect(canStillJoinTeam(deadline, end, obsEnd)).toBe(true);
    expect(canStillJoinTeam(new Date(deadline.getTime() + 1), end, obsEnd)).toBe(false);
  });

  it('stays OPEN when the timing is unknown', () => {
    // Hiding the prompt is the worse failure: it is the only thing that makes
    // somebody's records count.
    expect(canStillJoinTeam(new Date(), undefined, undefined)).toBe(true);
  });
});
