import { inject, Injectable } from '@angular/core';
import { Firestore, collection, getDocs } from '@angular/fire/firestore';
import { Functions, httpsCallable } from '@angular/fire/functions';
import {
  HubStats,
  RebuildHubStatsResult,
  RefreshHubCountsResult,
} from 'src/app/models/hub-stats';

/**
 * Reads the per-hub rollups. There are only ~10 docs, so the whole collection
 * is fetched once and all filtering runs client-side.
 */
@Injectable({ providedIn: 'root' })
export class HubStatsService {
  private firestore: Firestore = inject(Firestore);
  private functions: Functions = inject(Functions);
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
          // A hub with no synced events has totals but no byYear. Default
          // everything so the template needn't null-check.
          return {
            hubId: data.hubId ?? d.id,
            hubName: data.hubName ?? d.id,
            totals: data.totals ?? {
              events: 0, observations: 0, species: 0, participants: 0, score: 0,
              topSpecies: null, rarestSpecies: null,
            },
            byYear: data.byYear ?? {},
            unattributedEvents: data.unattributedEvents ?? 0,
            // Null rather than a zeroed block: "not fetched yet" and
            // "fetched, and the answer is nothing" must stay tellable apart,
            // because only the first means fall back to our own figures.
            inat: data.inat ?? null,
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

  /**
   * Rebuild hub attribution and rollups (admin only, enforced server-side).
   *
   * Kept out of HubsPage: under `environment.isFake` this service is mocked,
   * and injecting Functions in the page would start real Firebase Auth against
   * the empty dev config.
   *
   * @param {boolean} dryRun - report without writing
   * @return {Promise<RebuildHubStatsResult>} the callable's report
   */
  async rebuild(dryRun: boolean): Promise<RebuildHubStatsResult> {
    const call = httpsCallable<{ dryRun: boolean }, RebuildHubStatsResult>(
      this.functions,
      'rebuildHubStats',
    );
    const res = await call({ dryRun });
    return res.data;
  }

  /**
   * Refetch every hub's figures from iNaturalist now (admin only, enforced
   * server-side).
   *
   * The hourly schedule covers normal running; this exists so a new hub's
   * place id, or a fresh deploy, can be proved immediately rather than at the
   * top of the hour.
   *
   * @return {Promise<RefreshHubCountsResult>} what the refresh did
   */
  async refreshCounts(): Promise<RefreshHubCountsResult> {
    const call = httpsCallable<{ force: boolean }, RefreshHubCountsResult>(
      this.functions,
      'refreshHubCounts',
    );
    const res = await call({ force: true });
    return res.data;
  }

  /** Drop the cache so a pull-to-refresh actually refetches. */
  invalidate(): void {
    this.cached = null;
    this.inflight = null;
  }
}
