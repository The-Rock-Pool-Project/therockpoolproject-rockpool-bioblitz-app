/** The least a row needs for ordering. */
export interface OrderableHub {
  hubId: string;
  hubName: string;
}

/**
 * Order hubs for the list: your own first, then everyone else A-Z.
 *
 * Alphabetical rather than ranked because the client asked for the page to
 * read as somewhere to explore rather than a league table — "there's
 * certainly a desire to try and make it less competitive between the hubs"
 * (call, 2026-09-24). Pinning your own hub is the other half of that: the
 * hub most people opened the page for is the one they should not have to
 * hunt for, and pinning it costs nobody a position because there are no
 * positions any more.
 *
 * Pure, so the order is testable without a component. Does not mutate.
 *
 * @param {T[]} rows - the filtered rows
 * @param {string | null} homeHubId - the signed-in user's hub, if any
 * @return {T[]} a new array, home hub first
 */
export function orderHubs<T extends OrderableHub>(
  rows: T[],
  homeHubId: string | null,
): T[] {
  return [...rows].sort((a, b) => {
    // Only ever ONE hub can be home, so this cannot produce a tie it then
    // has to break arbitrarily.
    if (a.hubId === homeHubId) return -1;
    if (b.hubId === homeHubId) return 1;
    return a.hubName.localeCompare(b.hubName);
  });
}
