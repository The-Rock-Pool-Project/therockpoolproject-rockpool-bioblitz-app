import { Component, OnInit, inject } from '@angular/core';
import {
  BadgeProgress,
  BadgeSummary,
  BadgeValues,
  NextUp,
  deriveBadges,
  pickNextUp,
  summariseBadges,
} from 'src/app/models/badges';
import { BadgeService } from 'src/app/services/badges/badge.service';
import { DecorativeCircle, decorativeCircles } from 'src/app/utils/decorative-circles';

/** One of the three headline numbers above the badge grid. */
interface HeadlineStat {
  label: string;
  value: number;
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
