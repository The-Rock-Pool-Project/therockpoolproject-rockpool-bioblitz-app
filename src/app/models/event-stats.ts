import { AppEvent } from './event-domain';

/**
 * Headline figures for one event, as written by `functions/src/eventStats.ts`.
 *
 * Mirrors `EventTotals` there. The two projects cannot import each other, so
 * if one changes, change both.
 *
 * WHOSE NUMBERS: records, species and people come straight from iNaturalist,
 * so they match the event's project page. `score` is ours, research grade
 * only, because iNaturalist has no notion of rarity points. That mixed basis
 * is what the card's disclaimer exists to explain.
 */
export interface EventStats {
  eventId: string;
  records: number;
  /** Null when iNaturalist could not be asked. Not zero. */
  species: number | null;
  people: number;
  score: number;
}

/**
 * How long after an event ends the sync keeps refreshing it.
 *
 * MIRRORS `POST_EVENT_GRACE_MS` in functions/src/syncObservations.ts. Past
 * this an event is dormant and its figures are frozen, which is worth knowing
 * before treating a stale count as a bug.
 */
export const SYNC_GRACE_MS = 5 * 24 * 60 * 60 * 1000;

/**
 * Resolve an event's start, preferring the admin-declared live window.
 *
 * @param event the event
 * @return the start instant, or undefined when it has none
 */
export function eventStart(event: AppEvent): Date | undefined {
  const iso = event.liveStartsAt ?? event.startsAt;
  return iso ? new Date(iso) : undefined;
}

/**
 * Resolve an event's end.
 *
 * `liveEndsAt` FIRST, deliberately. `endsAt` is iNaturalist's `d2`, which
 * includes the verification days, so an event that finished at 14:30 can
 * carry an `endsAt` days later. Using it to decide "is this live" would call
 * a finished event live for a week.
 *
 * @param event the event
 * @return the end instant, or undefined when it has none
 */
export function eventEnd(event: AppEvent): Date | undefined {
  if (event.liveEndsAt) return new Date(event.liveEndsAt);
  if (event.endsAt) return new Date(event.endsAt);
  const start = eventStart(event);
  // The same 90-minute fallback the event list uses when iNat gives no end.
  return start ? new Date(start.getTime() + 90 * 60 * 1000) : undefined;
}

/**
 * Is this event running right now?
 *
 * @param event the event
 * @param now the current time
 * @return true when now sits inside the live window
 */
export function isLive(event: AppEvent, now: Date): boolean {
  const start = eventStart(event);
  const end = eventEnd(event);
  if (!start || !end) return false;
  return start.getTime() <= now.getTime() && now.getTime() <= end.getTime();
}

/**
 * Pick the event the card should show.
 *
 * A LIVE event wins, because during a BioBlitz that is the only one anybody
 * cares about. Otherwise the most recently finished, which is the usual case
 * and what people come back to look at.
 *
 * Future events are never chosen: a card of zeroes for something that has not
 * happened is worse than no card. Neither are events with no usable timing,
 * which would otherwise sort unpredictably.
 *
 * @param events every event known to the app
 * @param now the current time
 * @return the event to summarise, or undefined when there is none
 */
export function pickCardEvent(events: AppEvent[], now: Date): AppEvent | undefined {
  const dated = events.filter((e) => !!eventStart(e) && !!eventEnd(e));

  const live = dated.filter((e) => isLive(e, now));
  if (live.length) {
    // Most recently started, so an overlapping pair resolves predictably
    // rather than by array order.
    return live.sort((a, b) =>
      (eventStart(b) as Date).getTime() - (eventStart(a) as Date).getTime())[0];
  }

  const finished = dated.filter((e) => (eventEnd(e) as Date).getTime() < now.getTime());
  if (!finished.length) return undefined;
  return finished.sort((a, b) =>
    (eventEnd(b) as Date).getTime() - (eventEnd(a) as Date).getTime())[0];
}

/**
 * Narrow a list of events to a set of slugs.
 *
 * Both callers supply that set from a source that actually holds the
 * relationship, rather than from a field on the event:
 *
 *   hub page   `eventHubs`, the place-based attribution story 7.2 writes
 *   me page    `getJoinedEventSlugs`, the participant's membership
 *
 * THIS REPLACED a filter on `AppEvent.hub`, which looked right and returned
 * nothing. That field is parsed from a `hub:` line in the iNat project
 * description, and across 60 live child projects sampled on 2026-09-30 not
 * one sets it, so the hub card would have been empty on every hub in
 * production while looking fine against a hand-written fixture.
 *
 * @param events every event known to the app
 * @param slugs the slugs to keep
 * @return the matching events, in the order given
 */
export function eventsBySlug(events: AppEvent[], slugs: Set<string>): AppEvent[] {
  if (!slugs?.size) return [];
  return events.filter((e) => slugs.has(e.slug));
}

/**
 * Whether the sync still refreshes this event's figures.
 *
 * False means the numbers are frozen, not broken. Used to word the card
 * honestly rather than implying a live count.
 *
 * @param event the event
 * @param now the current time
 * @return true while the event is still being re-read
 */
export function isStillSyncing(event: AppEvent, now: Date): boolean {
  const end = eventEnd(event);
  if (!end) return false;
  return now.getTime() <= end.getTime() + SYNC_GRACE_MS;
}
