/**
 * Domain-level event shape used by every UI component and service.
 *
 * Sourced from iNaturalist's umbrella project via the `getEvents` Cloud
 * Function. Templates and services depend only on this interface; the iNat
 * payload is mapped to it server-side in `functions/src/events.ts`.
 */
export interface AppEvent {
  /** URL-safe slug. Also the Firestore doc ID under `events/{slug}`. */
  slug: string;
  /** Human-readable event title. */
  title: string;
  /** Free-form venue text. May be empty. */
  location?: string;
  /** Long-form description / blurb. */
  description?: string;
  /** Hero image URL. */
  headerImageUrl?: string;
  /** Small icon / thumbnail URL. */
  iconUrl?: string;
  /** iNaturalist project ID (numeric, stored as string for backwards compat). */
  inatProjectId?: string;
  /** ISO 8601 start timestamp (event begins). */
  startsAt: string;
  /** ISO 8601 end timestamp. Optional — single-day events expand to full day server-side. */
  endsAt?: string;
  /** Reserved for future test-event filtering; always false from iNat today. */
  isTest?: boolean;
  /** All children of the BioBlitz Battle umbrella are bioblitzes by definition. */
  isBioblitz: boolean;
}
