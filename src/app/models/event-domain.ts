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
  /** ISO 8601 start timestamp — iNat observation-window start (d1). */
  startsAt: string;
  /** ISO 8601 end timestamp — iNat observation-window end (d2; includes verification days). */
  endsAt?: string;
  /**
   * Optional fields parsed from an admin `[rockpool]` block in the iNat
   * project description (see `parseEventMeta` in functions/src/events.ts).
   * iNat's d1/d2 cover the whole observation window; these declare the real
   * live-event and verification timings, plus organiser notes.
   */
  /** ISO 8601 — when the live event actually starts. */
  liveStartsAt?: string;
  /** ISO 8601 — when the live event actually ends (drives the countdown). */
  liveEndsAt?: string;
  /** ISO 8601 — observation/verification submission deadline. */
  verifyEndsAt?: string;
  /** Where to meet for the event. */
  meetingPoint?: string;
  /** Organiser contact (email or text). */
  contact?: string;
  /** What participants should bring. */
  bring?: string;
  /**
   * Hub doc id from the `hubs/` Firestore collection. When set, the
   * join-confirmation Cloud Function reads that hub doc to populate
   * MailerLite `hub_name`, `hub_url`, `hub_email` merge fields so the
   * confirmation email renders hub-specific copy. Admins set this via
   * `hub: cornwall` in the `[rockpool]` block of the iNat project
   * description.
   */
  hub?: string;
  /**
   * iNat place id for the project. Surfaced from the iNat payload by
   * `toAppEvent` in functions/src/events.ts and forwarded to `onEventJoin`
   * so the function can resolve a hub from `hubs/{id}.inatPlaceId`. No
   * match → pilot/testing event routing (mirrors the Shiny app's logic).
   */
  placeId?: number;
  /**
   * Campaign hashtag for social sharing, stored WITHOUT the leading `#`.
   * Either an organiser's `hashtag:` override from the `[rockpool]` block or,
   * failing that, derived from the title server-side. Shares append the
   * project-wide tag from `environment.sharing.projectHashtag` after it.
   */
  hashtag?: string;
  /** Reserved for future test-event filtering; always false from iNat today. */
  isTest?: boolean;
  /** All children of the BioBlitz Battle umbrella are bioblitzes by definition. */
  isBioblitz: boolean;
}
