import { inject, Injectable } from '@angular/core';
import { Firestore, doc, getDoc } from '@angular/fire/firestore';
import { EventStats } from 'src/app/models/event-stats';

/**
 * Reads one event's headline figures, written by `functions/src/eventStats.ts`.
 *
 * One document, fetched by slug, so this is a single read rather than the
 * hundred-odd it would take to fold `userStats` and `taxonomyStats` on the
 * client. That is why the figures are computed server-side at all: the card
 * sits on the landing page, so the same answer would otherwise be recomputed
 * by every user on every visit.
 */
@Injectable({ providedIn: 'root' })
export class EventStatsService {
  private firestore: Firestore = inject(Firestore);
  private cache = new Map<string, EventStats | null>();

  /**
   * Fetch one event's figures.
   *
   * Returns null when the document does not exist, which is a normal state
   * rather than an error: an event that has never been fully synced has no
   * doc yet, and one that finished more than five days ago is dormant and
   * was never written. The card renders nothing in that case rather than a
   * row of zeroes, which would claim the event found nothing.
   *
   * @param slug the event slug, which is also the document id
   * @return the figures, or null when there are none
   */
  async getEventStats(slug: string): Promise<EventStats | null> {
    if (!slug) return null;
    if (this.cache.has(slug)) return this.cache.get(slug) ?? null;

    try {
      const snap = await getDoc(doc(this.firestore, `eventStats/${slug}`));
      const stats = snap.exists() ? this.normalise(slug, snap.data()) : null;
      this.cache.set(slug, stats);
      return stats;
    } catch (err) {
      console.warn('[EventStatsService] read failed', { slug, err });
      // NOT cached. A network blip should not pin the card shut for the rest
      // of the session; a missing document should.
      return null;
    }
  }

  /** Clears the cache, for pull-to-refresh. */
  invalidate(): void {
    this.cache.clear();
  }

  /**
   * Coerce a stored document into the shape the card expects.
   *
   * `species` stays nullable on purpose. The server writes null when
   * iNaturalist could not be asked, and defaulting that to 0 would turn
   * "we do not know" into "the event found none".
   *
   * @param slug the event slug
   * @param data the raw document
   * @return the figures, with everything but species defaulted to 0
   */
  private normalise(slug: string, data: Record<string, unknown>): EventStats {
    const num = (v: unknown): number => (typeof v === 'number' ? v : 0);
    return {
      eventId: typeof data['eventId'] === 'string' ? data['eventId'] : slug,
      records: num(data['records']),
      species: typeof data['species'] === 'number' ? data['species'] : null,
      people: num(data['people']),
      score: num(data['score']),
    };
  }
}
