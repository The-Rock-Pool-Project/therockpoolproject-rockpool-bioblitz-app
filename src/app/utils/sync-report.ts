/**
 * Wording for the admin re-sync result.
 *
 * Pure so the sentence can be pinned by tests: this is the line that has to
 * account for every observation iNaturalist returned, and the reason it
 * exists is that the old one did not.
 */

/**
 * What `forceEventSync` returns. Mirrors `SyncCounts` in
 * functions/src/syncObservations.ts.
 *
 * `observationsStored` and `observationsSkipped` are OPTIONAL because hosting
 * and functions deploy independently: a browser running this code can be
 * talking to a server that predates them. They arrive undefined then, not
 * zero — and `undefined` rendered straight into the toast reads "Synced
 * undefined observations".
 */
export interface ForceSyncResult {
  observationsFetched: number;
  observationsStored?: number;
  observationsSkipped?: number;
  deletedCount: number;
}

/**
 * Describe a completed re-sync.
 *
 * The toast used to report the FETCHED count alone, which is counted before
 * the team gate. At Kilve that produced "Synced 65 observations" while 11
 * were stored and the page's own Firestore count said 11 — two numbers on one
 * screen, disagreeing, with nothing to explain the gap. The skipped figure is
 * that explanation, so it leads whenever it is non-zero.
 *
 * @param result the callable's return value
 * @return a sentence that accounts for every observation fetched
 */
export function describeSync(result: ForceSyncResult): string {
  const { observationsFetched, observationsStored, observationsSkipped, deletedCount } = result;
  const removed = deletedCount ? `, ${deletedCount} removed` : '';

  // An older server sends neither count. Fall back to the fetched figure:
  // still the pre-gate number, i.e. wrong in exactly the way it always was,
  // but not visibly broken. Hosting and functions deploy separately, so this
  // combination is a normal state, not a corrupt one.
  const stored = typeof observationsStored === 'number' ?
    observationsStored :
    observationsFetched;

  if (!observationsSkipped) {
    const noun = stored === 1 ? 'observation' : 'observations';
    return `Synced ${stored} ${noun}${removed}`;
  }

  return `Synced ${stored} of ${observationsFetched} — ` +
    `${observationsSkipped} skipped, recorded by people not in a team${removed}`;
}
