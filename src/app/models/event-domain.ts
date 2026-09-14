/**
 * Domain-level event shape used across the app. Mapped from the iNat umbrella
 * project server-side in `functions/src/events.ts`.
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
  /** ISO 8601 start of the iNat observation window (d1). */
  startsAt: string;
  /** ISO 8601 end of the iNat observation window (d2, includes verification days). */
  endsAt?: string;
  /**
   * Optional fields parsed from the `[rockpool]` block in the iNat project
   * description (`parseEventMeta` in functions/src/events.ts). d1/d2 cover the
   * whole window; these give the live-event and verification timings.
   */
  /** ISO 8601 live event start. */
  liveStartsAt?: string;
  /** ISO 8601 live event end (drives the countdown). */
  liveEndsAt?: string;
  /** ISO 8601 observation/verification submission deadline. */
  verifyEndsAt?: string;
  /** Where to meet for the event. */
  meetingPoint?: string;
  /** Organiser contact (email or text). */
  contact?: string;
  /** What participants should bring. */
  bring?: string;
  /**
   * `hubs/` doc id, set via `hub: cornwall` in the `[rockpool]` block. The
   * join-confirmation function uses it for the MailerLite hub merge fields.
   */
  hub?: string;
  /**
   * iNat place id, forwarded to `onEventJoin` to resolve a hub from
   * `hubs/{id}.inatPlaceId`. No match falls back to pilot/testing routing.
   */
  placeId?: number;
  /**
   * Campaign hashtag, stored without the leading `#`. From the `hashtag:`
   * override in the `[rockpool]` block, otherwise derived from the title.
   */
  hashtag?: string;
  /** Reserved for future test-event filtering; always false from iNat today. */
  isTest?: boolean;
  /** All children of the BioBlitz Battle umbrella are bioblitzes by definition. */
  isBioblitz: boolean;
}
