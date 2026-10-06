import { Component, OnInit, inject } from '@angular/core';
import { ModalController, ToastController } from '@ionic/angular';
import { BadgeDetailPage } from 'src/app/pages/badge-detail/badge-detail.page';
import {
  BADGES,
  BadgeProgress,
  BadgeSummary,
  ParticipantTotals,
  deriveBadges,
  summariseBadges,
} from 'src/app/models/badges';
import { StatItem } from 'src/app/components/stat-bar/stat-bar.component';
import { inatListUrl } from 'src/app/models/hub-stats';
import { AuthService } from 'src/app/services/auth/auth.service';
import { InatCountsService } from 'src/app/services/inat-counts/inat-counts.service';
import { StatsService } from 'src/app/services/stats/stats.service';
import { BadgeService } from 'src/app/services/badges/badge.service';
import { UserService } from 'src/app/services/user/user.service';
import { EventService } from 'src/app/services/event/event.service';
import { EventStatsService } from 'src/app/services/event-stats/event-stats.service';
import { AppEvent } from 'src/app/models/event-domain';
import { EventStats, eventsBySlug, pickCardEvent } from 'src/app/models/event-stats';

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
  private modalCtrl = inject(ModalController);
  private inatCounts = inject(InatCountsService);
  private statsService = inject(StatsService);
  private userService = inject(UserService);
  private eventService = inject(EventService);
  private eventStatsService = inject(EventStatsService);

  /** This participant's running event, or their most recent one. */
  public cardEvent?: AppEvent;
  public cardStats: EventStats | null = null;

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

  /**
   * The measurements, kept so the headline row can fall back to them.
   *
   * ParticipantTotals rather than BadgeValues because the row shows a record
   * COUNT, which stopped being a badge metric when Rock Pooler became a
   * rarity-points sum on 2026-10-06.
   */
  private values: ParticipantTotals = {
    points: 0, records: 0, species: 0, events: 0, hubs: 0, crabs: 0, rare: 0,
  };

  public loading = true;
  public loadFailed = false;

  public badges: BadgeProgress[] = [];
  public headlineStats: StatItem[] = [];
  /**
   * The waiting-for-an-ID prompt, or null when we have no figure for it.
   */
  public awaiting: { count: number; href: string } | null = null;

  /**
   * Whether records and species came from iNaturalist. False means we are
   * showing our own figures instead, and neither links out.
   */
  public fromInat = false;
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
    this.inatCounts.invalidate();
    this.eventStatsService.invalidate();
    await this.load();
    (event.target as HTMLIonRefresherElement).complete();
  }

  private async load(): Promise<void> {
    this.loading = true;
    this.loadFailed = false;
    try {
      this.apply(await this.badgeService.getBadgeValues());
      await this.loadHeadline();
      await this.loadCard();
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

  /**
   * Load the summary card for this participant's running or most recent event.
   *
   * JOINED events only. Someone who recorded on iNaturalist without joining
   * in the app has nothing here, which is the same blind spot the team gate
   * has, and the reason the card's counts can exceed what we scored.
   *
   * Silent on failure: the badges below are the page's subject.
   */
  private async loadCard(): Promise<void> {
    try {
      const email = this.userService.userData?.email;
      if (!email) {
        this.cardEvent = undefined;
        this.cardStats = null;
        return;
      }
      const [all, joined] = await Promise.all([
        this.eventService.getEvents(),
        this.eventService.getJoinedEventSlugs(email),
      ]);
      this.cardEvent = pickCardEvent(eventsBySlug(all, joined), new Date());
      this.cardStats = this.cardEvent ?
        await this.eventStatsService.getEventStats(this.cardEvent.slug) :
        null;
    } catch (err) {
      console.warn('[me] latest event card unavailable', err);
      this.cardEvent = undefined;
      this.cardStats = null;
    }
  }

  /**
   * The five headline figures.
   *
   * Records and species come from iNaturalist, filtered to this participant
   * at research grade, so tapping one opens a list that agrees with it.
   * Points, events and hubs are ours — iNat has no view of any of them.
   *
   * Never fails the page. A participant who renamed their iNat login gets a
   * 422 back, and iNat can be unreachable; either way the row falls back to
   * our own figures WITHOUT links, and the badges below still render, since
   * they come from a document we already hold.
   */
  private async loadHeadline(): Promise<void> {
    const values = this.values;
    const uid = this.authService.getCurrentUserUid();

    let points = 0;
    try {
      points = uid ? await this.statsService.getTotalVerifiedScore(uid) : 0;
    } catch (err) {
      console.warn('[me] could not total the verified score', err);
    }

    let records = values.records;
    let species = values.species;
    this.fromInat = false;
    this.awaiting = null;
    if (uid) {
      try {
        const counts = await this.inatCounts.countsForUser(uid);
        records = counts.records;
        species = counts.species;
        this.fromInat = true;
        if (typeof counts.needsId === 'number') {
          this.awaiting = {
            count: counts.needsId,
            // The ordinary list, NOT the Identify tool: iNat filters your own
            // observations out of Identify, so it would open on an empty
            // grid — and a participant cannot agree with their own ID anyway.
            href: inatListUrl({ userId: uid, grade: 'needs_id' }),
          };
        }
      } catch (err) {
        console.warn('[me] iNaturalist counts unavailable, using our own', err);
      }
    }

    const link = (species_?: boolean): string | undefined =>
      this.fromInat && uid ? inatListUrl({ userId: uid, species: species_ }) : undefined;

    this.headlineStats = [
      { icon: 'records', value: records, label: 'records', href: link() },
      { icon: 'species', value: species, label: 'species', href: link(true) },
      { icon: 'points', value: points, label: 'rarity points' },
      { icon: 'events', value: values.events, label: values.events === 1 ? 'event' : 'events' },
      { icon: 'hubs', value: values.hubs, label: values.hubs === 1 ? 'hub' : 'hubs' },
    ];
  }

  private apply(values: ParticipantTotals): void {
    this.values = values;
    this.badges = deriveBadges(values);
    this.summary = summariseBadges(this.badges);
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
    if (this.summary.goldCount === this.summary.badgeCount) {
      return 'Every badge at gold. There is nothing left to collect — for now.';
    }
    // The middle sentence earns its place: four of the six badges count
    // research-grade records only, and research grade can be LOST when an
    // identification is disputed. So a figure under a badge can fall
    // overnight, which reads as a bug unless the screen has said it can
    // happen. The tier itself never goes backwards, hence the last sentence.
    return 'Badges count everything you have recorded with the project, not just ' +
      'one event. Most count records verified by the iNaturalist community, so ' +
      'totals can shift as identifications are agreed. Once earned, a tier is ' +
      'yours for good.';
  }

  trackByKey(_index: number, badge: BadgeProgress): string {
    return badge.key;
  }

  /**
   * The accessible name for a badge card.
   *
   * The card is a button wrapping a mark that is `aria-hidden` and three
   * loose lines of text, so without this a screen reader announces something
   * like "Crab Hunter 3 of 5 crab species Not yet, button" with no hint that
   * it opens anything.
   *
   * @param badge the badge the card is showing
   * @return a sentence naming the badge, the tier held and the action
   */
  badgeLabel(badge: BadgeProgress): string {
    const held = badge.tierText ? `${badge.tierText} earned` : 'not yet earned';
    return `${badge.name}, ${held}, ${badge.progressText}. How to earn this.`;
  }

  /**
   * Open the detail modal for one badge.
   *
   * Hands over the `BadgeProgress` the card is already drawn from rather than
   * a key to look up, so the modal cannot show a tier the card behind it
   * disagrees with.
   *
   * @param badge the badge whose card was tapped
   * @return resolves once the modal has been dismissed
   */
  async openBadge(badge: BadgeProgress): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: BadgeDetailPage,
      componentProps: { badge },
      // A box, not the full-screen takeover every other modal here uses:
      // this is a paragraph and three marks, and a whole screen for that
      // left two thirds of the viewport empty.
      cssClass: 'box-modal',
    });
    await modal.present();
    await modal.onDidDismiss();
  }
}
