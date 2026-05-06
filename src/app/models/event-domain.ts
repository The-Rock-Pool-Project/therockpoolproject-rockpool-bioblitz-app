import { WebflowEvent } from './event';

/**
 * Domain-level event shape used by every UI component and service.
 *
 * Decouples templates from the underlying data source (Webflow today, iNat
 * after Phase 2). Always converted from raw source data via {@link toAppEvent}
 * before reaching consumers.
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
  /** iNaturalist project ID or slug. Today's data has both formats. */
  inatProjectId?: string;
  /** ISO 8601 start timestamp (event begins). */
  startsAt: string;
  /** ISO 8601 end timestamp. Optional — Webflow events don't expose one yet; iNat will. */
  endsAt?: string;
  /** Marked as a test event by the source (Webflow `test-event` flag). */
  isTest?: boolean;
  /** Source-confirmed bioblitz event (Webflow `this-is-not-a-bioblitz` inverted). */
  isBioblitz: boolean;
}

/**
 * Map a raw Webflow event payload to the domain shape. Tolerates the
 * historical shape variations (Date vs ISO string, missing optional fields).
 */
export function toAppEvent(raw: WebflowEvent): AppEvent {
  const fd = raw.fieldData;
  const dateField = fd['date---helps-us-only-shows-upcoming-events-we-cant-do-this-using-the-date-and-time-field'];
  const startsRaw = fd['exact-time-the-blitz-game-will-start'] ?? dateField;
  const startsAt = startsRaw instanceof Date
    ? startsRaw.toISOString()
    : startsRaw
      ? String(startsRaw)
      : '';

  return {
    slug: fd.slug,
    title: fd.name,
    location: fd.location,
    description: fd['post-body-2'] || fd['short-description-2'] || undefined,
    headerImageUrl: fd['main-image']?.url ?? fd.thumbnail?.url,
    iconUrl: fd.thumbnail?.url,
    inatProjectId: fd['project-id'],
    startsAt,
    endsAt: undefined,
    isTest: !!fd['test-event'],
    isBioblitz: !fd['this-is-not-a-bioblitz'],
  };
}
