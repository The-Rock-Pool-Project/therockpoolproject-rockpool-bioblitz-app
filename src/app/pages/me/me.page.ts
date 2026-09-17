import { Component, OnInit, inject } from '@angular/core';
import { ToastController } from '@ionic/angular';
import {
  BADGES,
  BadgeProgress,
  BadgeSummary,
  BadgeValues,
  NextUp,
  deriveBadges,
  pickNextUp,
  summariseBadges,
} from 'src/app/models/badges';
import { AuthService } from 'src/app/services/auth/auth.service';
import { BadgeService } from 'src/app/services/badges/badge.service';
import { DecorativeCircle, decorativeCircles } from 'src/app/utils/decorative-circles';

/** One of the three headline numbers above the badge grid. */
interface HeadlineStat {
  label: string;
  value: number;
}

/** One row of the dry run's tier spread, ready to render. */
interface SpreadRow {
  name: string;
  bronze: number;
  silver: number;
  gold: number;
}

/**
 * Achievements tab.
 *
 * Built from the Claude Design handoff (2026-09-14). The governing idea is
 * that an unearned badge is shown in full brand colour with a progress arc,
 * never greyed out — the client's reason being that "if they don't know about
 * it, they won't try and collect it". The only grey in a badge is the empty
 * part of its track.
 *
 * All tier arithmetic lives in `models/badges.ts` so it can be tested without
 * a component; this class only fetches and arranges.
 */
@Component({
  selector: 'app-me',
  templateUrl: './me.page.html',
  styleUrls: ['./me.page.scss'],
  standalone: false,
})
export class MePage implements OnInit {
  private badgeService = inject(BadgeService);
  private authService = inject(AuthService);
  private toastCtrl = inject(ToastController);

  // --- Admin rebuild panel ----------------------------------------------
  // A one-off backfill for history predating the feature, not a per-user
  // refresh: one run writes state for EVERY participant it finds. Ordinary
  // participants never press anything — refreshBadgesForEvent updates them on
  // each sync tick. rebuildUserBadges re-checks admin status server-side.
  public isAdmin = false;
  public rebuildRunning = false;
  public rebuildSummary: string | null = null;
  /** Per-badge tier counts from the last run; the thing to read before writing. */
  public tierSpread: SpreadRow[] = [];

  public loading = true;
  public loadFailed = false;

  public badges: (BadgeProgress & { circles: DecorativeCircle[] })[] = [];
  public nextUp: NextUp | null = null;
  public headlineStats: HeadlineStat[] = [];
  public summary: BadgeSummary = {
    tiersEarned: 0, badgesStarted: 0, goldCount: 0,
    isNewParticipant: true, totalTiers: 0, badgeCount: 0,
  };

  async ngOnInit(): Promise<void> {
    await this.load();
    await this.checkAdmin();
  }

  private async checkAdmin(): Promise<void> {
    try {
      this.isAdmin = await this.authService.isAdmin();
    } catch (err) {
      // Its own catch, separate from the badge load: "not an admin" and "the
      // check failed" otherwise look identical, which cost real debugging
      // time on the hubs page.
      console.warn('[me] admin check failed', err);
      this.isAdmin = false;
    }
  }

  /**
   * Backfill every participant's badges from the full observation history.
   *
   * Dry run first, always. Awards are never revoked by design, so an
   * over-award has no way back — the tier spread is the only chance to see a
   * mis-set threshold before it is permanent.
   *
   * @param {boolean} dryRun - report without writing
   */
  async rebuild(dryRun: boolean): Promise<void> {
    if (this.rebuildRunning) return;
    this.rebuildRunning = true;
    this.rebuildSummary = null;
    this.tierSpread = [];
    try {
      const r = await this.badgeService.rebuildAll(dryRun);

      console.info('[me] rebuildUserBadges result', r);
      console.table(r.tierSpread);
      // The busiest participants, for checking records and species against
      // what iNat reports for them in the umbrella project.
      console.table(r.sample);

      // `key` here is the server's badge `id` — the two lists are keyed the
      // same ('records', 'species', …); only the client carries the name.
      this.tierSpread = BADGES.map((b) => ({
        name: b.name,
        bronze: r.tierSpread[b.key]?.bronze ?? 0,
        silver: r.tierSpread[b.key]?.silver ?? 0,
        gold: r.tierSpread[b.key]?.gold ?? 0,
      }));

      this.rebuildSummary =
        `${dryRun ? 'Dry run: ' : ''}` +
        `${r.participants} participants from ` +
        `${r.observations.toLocaleString()} observations. ` +
        (dryRun ?
          'Nothing written. Check the spread below, then Rebuild.' :
          `${r.awarded} had new tiers awarded.`);

      if (!dryRun) {
        this.badgeService.invalidate();
        await this.load();
      }
      await this.toast(this.rebuildSummary);
    } catch (err) {
      console.error('[me] rebuildUserBadges failed', err);
      await this.toast('Rebuild failed. See console.');
    } finally {
      this.rebuildRunning = false;
    }
  }

  private async toast(message: string): Promise<void> {
    const t = await this.toastCtrl.create({ message, duration: 5000, position: 'top' });
    await t.present();
  }

  async doRefresh(event: CustomEvent): Promise<void> {
    this.badgeService.invalidate();
    await this.load();
    (event.target as HTMLIonRefresherElement).complete();
  }

  private async load(): Promise<void> {
    this.loading = true;
    this.loadFailed = false;
    try {
      this.apply(await this.badgeService.getBadgeValues());
    } catch (err) {
      // A rules rejection and an offline read both land here. Saying so beats
      // rendering an all-zero screen, which would read as "you have achieved
      // nothing" rather than "we could not check".
      console.error('[me] failed to load badge values', err);
      this.loadFailed = true;
    } finally {
      this.loading = false;
    }
  }

  private apply(values: BadgeValues): void {
    this.badges = deriveBadges(values)
      // Small cards, so a small anchor range — a 170px circle would swallow
      // a 185px card.
      .map((b) => ({
        ...b,
        circles: decorativeCircles(b.key, { anchor: [52, 106], satellite: [18, 48] }),
      }));
    this.nextUp = pickNextUp(this.badges);
    this.summary = summariseBadges(this.badges);
    // Only these three; the design shows records, species and events.
    this.headlineStats = [
      { label: 'records', value: values.records },
      { label: 'species', value: values.species },
      { label: 'events', value: values.events },
    ];
  }

  /**
   * Contextual footnote. For someone with nothing yet it explains why the
   * screen is full of colour rather than empty slots — which is the single
   * most likely thing to be misread on a first visit.
   */
  get footnote(): string {
    if (this.summary.isNewParticipant) {
      return 'Every badge is shown from day one, in colour, with the number that ' +
        'earns Bronze. The arc fills as your records come in.';
    }
    if (this.nextUp === null) {
      return 'Every badge at gold. There is nothing left to collect — for now.';
    }
    return 'Badges count everything you have recorded with the project, not just ' +
      'one event. Once earned, a tier is yours for good.';
  }

  trackByKey(_index: number, badge: BadgeProgress): string {
    return badge.key;
  }
}
