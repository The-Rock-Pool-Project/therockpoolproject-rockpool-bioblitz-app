import { inject, Injectable } from '@angular/core';
import { Firestore, collection, getDocs } from '@angular/fire/firestore';
import { HubStats } from 'src/app/models/hub-stats';

/**
 * Reads the per-hub rollups. One document per hub (~10), so the whole
 * collection is fetched in a single query and every filter the page offers —
 * period, search, ranking — runs client-side against it.
 */
@Injectable({ providedIn: 'root' })
export class HubStatsService {
  private firestore: Firestore = inject(Firestore);
  private cached: HubStats[] | null = null;
  private inflight: Promise<HubStats[]> | null = null;

  async getHubStats(): Promise<HubStats[]> {
    if (this.cached) return this.cached;
    if (this.inflight) return this.inflight;

    this.inflight = (async () => {
      try {
        const snap = await getDocs(collection(this.firestore, 'hubStats'));
        const stats = snap.docs.map((d) => {
          const data = d.data() as Partial<HubStats>;
          // Defaulted rather than trusted: a hub that has never had an event
          // synced gets a doc with totals but no byYear, and
          // the template must not have to null-check every access.
          return {
            hubId: data.hubId ?? d.id,
            hubName: data.hubName ?? d.id,
            totals: data.totals ?? {
              events: 0, observations: 0, species: 0, participants: 0, score: 0,
              topSpecies: null, rarestSpecies: null,
            },
            byYear: data.byYear ?? {},
            unattributedEvents: data.unattributedEvents ?? 0,
            excludedEvents: data.excludedEvents ?? 0,
          } as HubStats;
        });
        this.cached = stats;
        return stats;
      } finally {
        this.inflight = null;
      }
    })();
    return this.inflight;
  }

  /** Drop the cache so a pull-to-refresh actually refetches. */
  invalidate(): void {
    this.cached = null;
    this.inflight = null;
  }
}
