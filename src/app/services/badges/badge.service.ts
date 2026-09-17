import { inject, Injectable } from '@angular/core';
import { Firestore, doc, getDoc } from '@angular/fire/firestore';
import { Auth } from '@angular/fire/auth';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { BadgeValues, RebuildUserBadgesResult } from 'src/app/models/badges';

/** Everything zero — a participant with no records yet, and the safe default. */
const NO_VALUES: BadgeValues = {
  records: 0, species: 0, events: 0, hubs: 0, crabs: 0, rare: 0,
};

/**
 * Reads a participant's badge measurements.
 *
 * The server keeps an append-only state document per user
 * (`userBadgeState/{uid}`, see functions/src/badges.ts) holding the distinct
 * sets and a per-event record count. Counting here rather than storing six
 * totals means one document round-trip and no second thing to keep in step.
 */
@Injectable({ providedIn: 'root' })
export class BadgeService {
  private firestore: Firestore = inject(Firestore);
  private auth: Auth = inject(Auth);
  private functions: Functions = inject(Functions);
  private cached: BadgeValues | null = null;

  async getBadgeValues(): Promise<BadgeValues> {
    if (this.cached) return this.cached;

    const uid = this.auth.currentUser?.uid;
    if (!uid) return { ...NO_VALUES };

    const snap = await getDoc(doc(this.firestore, `userBadgeState/${uid}`));
    if (!snap.exists()) {
      // Not an error: a participant who has never had an event synced simply
      // has no state document yet.
      this.cached = { ...NO_VALUES };
      return this.cached;
    }

    const d = snap.data() as {
      recordsByEvent?: Record<string, number>;
      species?: number[];
      crabSpecies?: number[];
      rareSpecies?: number[];
      hubs?: string[];
    };

    const byEvent = d.recordsByEvent ?? {};
    this.cached = {
      records: Object.values(byEvent).reduce((n, v) => n + (v ?? 0), 0),
      // An event only counts once the participant has recorded at it, which is
      // what having a key here means.
      events: Object.values(byEvent).filter((v) => v > 0).length,
      species: d.species?.length ?? 0,
      crabs: d.crabSpecies?.length ?? 0,
      rare: d.rareSpecies?.length ?? 0,
      hubs: d.hubs?.length ?? 0,
    };
    return this.cached;
  }

  /**
   * Rebuild EVERY participant's badges from the full observation history
   * (admin only, enforced server-side).
   *
   * Not a per-user refresh, despite the button being on this page: one run
   * populates the whole user base. It exists only because there is history
   * predating the feature — from here on `refreshBadgesForEvent` keeps
   * everyone current on each sync tick, with no admin involved.
   *
   * Kept out of MePage for the same reason as HubStatsService.rebuild: under
   * `environment.isFake` this service is mocked, and injecting Functions in
   * the page would start real Firebase against the empty dev config.
   *
   * @param {boolean} dryRun - report without writing
   * @return {Promise<RebuildUserBadgesResult>} the callable's report
   */
  async rebuildAll(dryRun: boolean): Promise<RebuildUserBadgesResult> {
    const call = httpsCallable<{ dryRun: boolean }, RebuildUserBadgesResult>(
      this.functions,
      'rebuildUserBadges',
    );
    const res = await call({ dryRun });
    return res.data;
  }

  /** Drop the cache so a pull-to-refresh actually refetches. */
  invalidate(): void {
    this.cached = null;
  }
}
