import * as admin from "firebase-admin";
import { Observation } from "./models/inat";
import { inatFetch } from "./services/inat-client";

/**
 * iNat API base, honouring the same override as syncObservations.ts so the
 * load-test harness can point both at a stub.
 *
 * Deliberately duplicated rather than imported: syncObservations imports this
 * module, so importing its const back would be a cycle.
 */
const INAT_API = process.env.INAT_API_BASE || "https://api.inaturalist.org/v1";

/**
 * Per-event headline figures, for the "Latest BioBlitz" card.
 *
 * WHOSE NUMBERS THESE ARE matters, and is the reason this file exists rather
 * than the figures being folded out of `userStats` like everything else.
 *
 * records, species and people come STRAIGHT FROM iNATURALIST, so the card
 * agrees with the event's project page. Our own stored observations are a
 * subset: `syncObservations` drops anything recorded by someone with no team
 * in this event, which at Kilve on 2026-09-26 meant 11 of 65. A card on the
 * landing page announcing 11 for an event iNat shows as 65 would be the most
 * visible wrong number in the app.
 *
 * `score` is the exception and is OURS, research grade, the sum of
 * `userStats.actualScore`. iNaturalist has no notion of rarity points, so
 * there is nothing to agree with. That mixed basis is exactly what the card's
 * disclaimer has to explain: the counts include people we never scored.
 */
export interface EventTotals {
  /** Every observation in the project and date window, all grades. */
  records: number;
  /**
   * As iNaturalist counts species, which is NOT distinct taxon ids.
   *
   * NULL when iNaturalist could not be asked. Not 0: zero claims the event
   * found nothing, which is a different statement and a wrong one. The card
   * drops the figure rather than showing a number it does not have.
   */
  species: number | null;
  /** Distinct observers. */
  people: number;
  /** Rarity points, ours, research grade only. */
  score: number;
}

/** What `tallyFetched` can work out without asking iNaturalist anything. */
export interface FetchedTally {
  records: number;
  people: number;
}

/**
 * Count records and observers from an already-fetched observation list.
 *
 * Free: `syncSingleEvent` has this array in hand on every full reconcile, and
 * it is the complete set for the project and window because `fetchPages`
 * applies no quality-grade filter. So these two figures cost no extra call
 * and match the project page exactly.
 *
 * ONLY VALID ON A FULL RECONCILE. An incremental sync fetches just the
 * observations above the cursor, so counting that would report a handful of
 * records for an event with hundreds.
 *
 * @param {Observation[]} observations the complete fetched set for the window
 * @return {FetchedTally} records and distinct observers
 */
export function tallyFetched(observations: Observation[]): FetchedTally {
  const people = new Set<string>();
  for (const obs of observations) {
    const login = obs.user?.login;
    if (typeof login === "string" && login.length > 0) people.add(login);
  }
  return { records: observations.length, people: people.size };
}

/**
 * Ask iNaturalist how many species the project holds.
 *
 * The one figure the fetched set cannot give correctly. Counting distinct
 * `taxon.id` looks equivalent and is not: iNat's species count rolls
 * coarser identifications into their descendants and excludes taxa above
 * species rank. Measured on Kilve 2026-09-30, iNat said 35 where distinct
 * taxon ids gave 47, because 12 of those sit at genus or above.
 *
 * Returns null rather than throwing. A missing species figure should leave
 * the rest of the card standing, not fail an event's whole sync.
 *
 * @param {string} projectId the event's iNaturalist project
 * @param {Date} startTime start of the observation window
 * @param {Date} endTime end of the observation window
 * @return {Promise<number | null>} the species count, or null if iNat could not be asked
 */
export async function fetchSpeciesCount(
  projectId: string,
  startTime: Date,
  endTime: Date
): Promise<number | null> {
  const params = new URLSearchParams({
    project_id: projectId,
    d1: startTime.toISOString(),
    d2: endTime.toISOString(),
    // The tally only; we never want the rows.
    per_page: "0",
  });
  try {
    const { res } = await inatFetch(`${INAT_API}/observations/species_counts?${params.toString()}`);
    if (!res.ok) {
      console.warn(`[eventStats] species_counts HTTP ${res.status} for project ${projectId}`);
      return null;
    }
    const payload = await res.json() as { total_results?: number };
    return typeof payload.total_results === "number" ? payload.total_results : null;
  } catch (err) {
    console.warn(`[eventStats] species_counts failed for project ${projectId}`, err);
    return null;
  }
}

/**
 * Write one event's headline figures.
 *
 * Whole-doc set, not a merge: every field is computed from the same moment,
 * and a merge would let a stale species count sit beside fresh records. The
 * doc id is the event slug, so the client reads exactly one document.
 *
 * Swallows its own errors. This is a summary card; it must never be the
 * reason an event's sync fails.
 *
 * @param {FirebaseFirestore.Firestore} db Firestore instance
 * @param {string} eventId the event slug
 * @param {EventTotals} totals the figures to store
 * @return {Promise<void>} resolves once the write has been attempted
 */
export async function writeEventStats(
  db: FirebaseFirestore.Firestore,
  eventId: string,
  totals: EventTotals
): Promise<void> {
  try {
    await db.collection("eventStats").doc(eventId).set({
      eventId,
      ...totals,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    console.log(
      `[eventStats] ${eventId}: ${totals.records} records, ${totals.species} species, ` +
      `${totals.people} people, ${totals.score} points`
    );
  } catch (err) {
    console.warn(`[eventStats] write failed for ${eventId}`, err);
  }
}
