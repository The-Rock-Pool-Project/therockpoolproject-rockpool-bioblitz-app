import { AppEvent } from './event-domain';
import {
  eventEnd,
  hubEvents,
  isLive,
  isStillSyncing,
  participantEvents,
  pickCardEvent,
} from './event-stats';

/**
 * Which event the "Latest BioBlitz" card summarises.
 *
 * The trap worth pinning is `endsAt`. It is iNaturalist's `d2`, which
 * INCLUDES the verification days, so a finished event carries an end date
 * days after it actually stopped. Kilve ran 26 Sept 13:00 to 14:30 and its
 * verification window ran on afterwards. Using `endsAt` to decide liveness
 * would have called it live for the rest of the week and shown it as the
 * running event while people were at home.
 */

const ev = (over: Partial<AppEvent>): AppEvent => ({
  slug: 'e', title: 'Event', isBioblitz: true, startsAt: '', ...over,
} as AppEvent);

describe('eventEnd', () => {
  it('prefers liveEndsAt over the iNat window', () => {
    const e = ev({
      startsAt: '2026-09-26T12:00:00Z',
      liveEndsAt: '2026-09-26T13:30:00Z',
      endsAt: '2026-10-01T23:59:59Z',
    });
    expect(eventEnd(e)?.toISOString()).toBe('2026-09-26T13:30:00.000Z');
  });

  it('falls back to endsAt when there is no declared live end', () => {
    const e = ev({ startsAt: '2026-09-26T12:00:00Z', endsAt: '2026-09-26T14:00:00Z' });
    expect(eventEnd(e)?.toISOString()).toBe('2026-09-26T14:00:00.000Z');
  });

  it('falls back to 90 minutes when iNat gives no end at all', () => {
    const e = ev({ startsAt: '2026-09-26T12:00:00Z' });
    expect(eventEnd(e)?.toISOString()).toBe('2026-09-26T13:30:00.000Z');
  });
});

describe('isLive', () => {
  const e = ev({
    startsAt: '2026-09-26T12:00:00Z',
    liveEndsAt: '2026-09-26T13:30:00Z',
    endsAt: '2026-10-01T23:59:59Z',
  });

  it('is live inside the window', () => {
    expect(isLive(e, new Date('2026-09-26T12:30:00Z'))).toBe(true);
  });

  it('is NOT live after the live window, even though endsAt is days away', () => {
    // The whole point. endsAt says 1 Oct; the event stopped at 13:30.
    expect(isLive(e, new Date('2026-09-28T10:00:00Z'))).toBe(false);
  });

  it('is not live before it starts', () => {
    expect(isLive(e, new Date('2026-09-26T11:59:00Z'))).toBe(false);
  });

  it('is not live for an event with no timing', () => {
    expect(isLive(ev({ startsAt: '' }), new Date())).toBe(false);
  });
});

describe('pickCardEvent', () => {
  const past = ev({ slug: 'past', startsAt: '2026-09-01T12:00:00Z', liveEndsAt: '2026-09-01T13:30:00Z' });
  const recent = ev({ slug: 'recent', startsAt: '2026-09-26T12:00:00Z', liveEndsAt: '2026-09-26T13:30:00Z' });
  const future = ev({ slug: 'future', startsAt: '2026-12-01T12:00:00Z', liveEndsAt: '2026-12-01T13:30:00Z' });
  const live = ev({ slug: 'live', startsAt: '2026-09-28T09:00:00Z', liveEndsAt: '2026-09-28T23:00:00Z' });

  it('takes the most recently finished when nothing is live', () => {
    const now = new Date('2026-09-28T10:00:00Z');
    expect(pickCardEvent([past, recent, future], now)?.slug).toBe('recent');
  });

  it('PREFERS a live event over a more recently finished one', () => {
    const now = new Date('2026-09-28T10:00:00Z');
    expect(pickCardEvent([past, recent, future, live], now)?.slug).toBe('live');
  });

  it('never picks an event that has not happened', () => {
    const now = new Date('2026-11-01T00:00:00Z');
    expect(pickCardEvent([future], now)).toBeUndefined();
  });

  it('ignores events with no usable timing rather than sorting them randomly', () => {
    const now = new Date('2026-09-28T10:00:00Z');
    expect(pickCardEvent([ev({ slug: 'undated', startsAt: '' }), recent], now)?.slug).toBe('recent');
  });

  it('is undefined when there is nothing to show', () => {
    expect(pickCardEvent([], new Date())).toBeUndefined();
  });

  it('resolves overlapping live events by most recent start, not array order', () => {
    const now = new Date('2026-09-28T12:00:00Z');
    const earlier = ev({ slug: 'earlier', startsAt: '2026-09-28T08:00:00Z', liveEndsAt: '2026-09-28T23:00:00Z' });
    const later = ev({ slug: 'later', startsAt: '2026-09-28T11:00:00Z', liveEndsAt: '2026-09-28T23:00:00Z' });
    expect(pickCardEvent([earlier, later], now)?.slug).toBe('later');
    expect(pickCardEvent([later, earlier], now)?.slug).toBe('later');
  });
});

describe('isStillSyncing', () => {
  const e = ev({ startsAt: '2026-09-26T12:00:00Z', liveEndsAt: '2026-09-26T13:30:00Z' });

  it('is true inside the five-day grace', () => {
    expect(isStillSyncing(e, new Date('2026-09-30T00:00:00Z'))).toBe(true);
  });

  it('is false once the event has gone dormant', () => {
    // Past this the figures are frozen, which is not the same as wrong.
    expect(isStillSyncing(e, new Date('2026-10-02T00:00:00Z'))).toBe(false);
  });
});

describe('hubEvents', () => {
  const a = ev({ slug: 'a', hub: 'kilve' });
  const b = ev({ slug: 'b', hub: 'ovingdean' });
  const none = ev({ slug: 'none' });

  it("keeps only that hub's events", () => {
    expect(hubEvents([a, b, none], 'kilve').map((e) => e.slug)).toEqual(['a']);
  });

  it('treats an event with NO hub as belonging to none of them', () => {
    // Not a wildcard. An unattributed event showing up on every hub page
    // would be worse than it showing up on none.
    expect(hubEvents([none], 'kilve')).toEqual([]);
  });

  it('is empty for a missing hub id rather than returning everything', () => {
    expect(hubEvents([a, b], '')).toEqual([]);
  });
});

describe('participantEvents', () => {
  const a = ev({ slug: 'a' });
  const b = ev({ slug: 'b' });

  it('keeps only the events they joined', () => {
    expect(participantEvents([a, b], new Set(['b'])).map((e) => e.slug)).toEqual(['b']);
  });

  it('is empty when they have joined nothing', () => {
    expect(participantEvents([a, b], new Set())).toEqual([]);
  });

  it('survives a missing set rather than throwing', () => {
    expect(participantEvents([a, b], undefined as unknown as Set<string>)).toEqual([]);
  });
});
