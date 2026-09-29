/**
 * Team membership helpers.
 *
 * Pure on purpose: both of these decide whether a prompt appears, and both
 * have a boundary that is easy to get wrong and invisible when it is. Keeping
 * them out of the component is what makes them testable without a DOM.
 *
 * Background: an event's observations only count if the recorder's iNaturalist
 * login sits in a `teams` doc for that event — `syncObservations.ts` drops
 * everything else. At Kilve (26 Sept 2026) that cost 54 of 65 observations.
 */

/**
 * How long after an event ends the sync keeps attributing observations.
 *
 * MIRRORS `POST_EVENT_GRACE_MS` in functions/src/syncObservations.ts. If that
 * constant moves, move this one: past it, joining a team changes nothing
 * because the event has gone dormant and is never re-read.
 */
export const SYNC_GRACE_MS = 5 * 24 * 60 * 60 * 1000;

/**
 * What we currently know about the signed-in user's team for an event.
 *
 * `TeamService.currentTeam` is a `BehaviorSubject` seeded `undefined`, so it
 * carries THREE states rather than two, and a plain `!team` check conflates
 * the first two — flashing "you have no team" at someone who does, every time
 * the page loads.
 *
 * Note `undefined` is genuinely ambiguous: it means "not loaded yet" AND is
 * re-emitted by `removeUserFromTeam`. Callers must render neither branch on
 * `loading`. Leaving a team also removes event membership, so after a leave
 * the user is no longer a member and the join button is the correct thing to
 * show once the reload settles.
 */
export type TeamState = 'loading' | 'none' | 'has';

/**
 * Classify a `currentTeam` emission.
 *
 * @param value the raw BehaviorSubject value
 * @return which of the three states it represents
 */
export function teamState(value: unknown): TeamState {
  if (value === undefined) return 'loading';
  if (value === null) return 'none';
  return 'has';
}

/**
 * The last moment at which joining a team can still change the figures.
 *
 * Deliberately LATER than the page's `canJoin` cutoff. `canJoin` ends at
 * max(endsAt, verifyEndsAt ?? start+4d), but the sync keeps attributing for
 * five days after the event ends — at Kilve those were 30 Sept 13:00 and
 * 1 Oct 14:30, so for 25 hours joining a team would have worked while the UI
 * hid the button.
 *
 * @param endTime the event's end, as EventService.endTime resolves it
 * @param obsEndTime the verification deadline, as EventService.obsEndTime does
 * @return the deadline, or undefined when the event has no usable timing
 */
export function teamJoinDeadline(endTime?: Date, obsEndTime?: Date): Date | undefined {
  const candidates: number[] = [];
  if (endTime) candidates.push(endTime.getTime() + SYNC_GRACE_MS);
  if (obsEndTime) candidates.push(obsEndTime.getTime());
  if (!candidates.length) return undefined;
  return new Date(Math.max(...candidates));
}

/**
 * Whether the "join a team" prompt is still worth showing.
 *
 * Returns TRUE when the timing is unknown. Showing a prompt that turns out to
 * be pointless is a smaller failure than hiding the one thing that makes
 * somebody's records count.
 *
 * @param now the current time
 * @param endTime the event's end
 * @param obsEndTime the verification deadline
 * @return true while a late team join can still be picked up by the sync
 */
export function canStillJoinTeam(now: Date, endTime?: Date, obsEndTime?: Date): boolean {
  const deadline = teamJoinDeadline(endTime, obsEndTime);
  return deadline ? now.getTime() <= deadline.getTime() : true;
}
