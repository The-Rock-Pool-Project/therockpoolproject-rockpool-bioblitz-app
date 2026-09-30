import { Component, OnInit, inject } from '@angular/core';
import { DecorativeCircle, decorativeCircles } from 'src/app/utils/decorative-circles';
import { ToastController } from '@ionic/angular';
import { HubStats, HubTotals } from 'src/app/models/hub-stats';
import { AuthService } from 'src/app/services/auth/auth.service';
import { HubStatsService } from 'src/app/services/hub-stats/hub-stats.service';
import { MemberService } from 'src/app/services/member/member.service';
import { orderHubs } from 'src/app/utils/hub-order';
import { toSmallVariant } from 'src/app/utils/inat-photo';
import { EventService } from 'src/app/services/event/event.service';
import { EventStatsService } from 'src/app/services/event-stats/event-stats.service';
import { AppEvent } from 'src/app/models/event-domain';
import { EventStats, pickCardEvent } from 'src/app/models/event-stats';

/** One card: a hub reduced to the selected period. */
interface HubRow {
  hubId: string;
  hubName: string;
  totals: HubTotals;
  /** Decorative background circles, stable per hub. */
  circles: DecorativeCircle[];
  /** The signed-in user's own hub, pinned to the top and labelled. */
  isHome: boolean;
  /** Most-recorded species for the selected period, or null. */
  top: { name: string; photo: string | null } | null;
  /** Rarest find for the selected period, or null. */
  rarest: { name: string; score: number; photo: string | null } | null;
}

/** `'all'` or a four-digit year. */
type Period = string;

const ALL_TIME: Period = 'all';

/** Full cards, or one line per hub. */
type HubsView = 'cards' | 'list';

const VIEW_STORAGE_KEY = 'hubs.view';

/**
 * The view the user last chose. localStorage can throw (private mode, blocked
 * site data), so fall back to cards.
 *
 * @return {HubsView} the stored view, or cards
 */
function readStoredView(): HubsView {
  try {
    return localStorage.getItem(VIEW_STORAGE_KEY) === 'list' ? 'list' : 'cards';
  } catch {
    return 'cards';
  }
}

/**
 * Hub stats, listed A-Z.
 *
 * Filtering is client-side because the `hubStats` collection is only ~10
 * small documents.
 */
@Component({
  selector: 'app-hubs',
  templateUrl: './hubs.page.html',
  styleUrls: ['./hubs.page.scss'],
  standalone: false,
})
export class HubsPage implements OnInit {
  private hubStatsService = inject(HubStatsService);
  private eventService = inject(EventService);
  private eventStatsService = inject(EventStatsService);

  /**
   * The running event, or the most recent one, ACROSS EVERY HUB.
   *
   * Unfiltered on purpose: this page lists all the hubs, so the event worth
   * surfacing is whichever is happening, wherever. The hub detail page scopes
   * the same card to one hub.
   */
  public cardEvent?: AppEvent;
  public cardStats: EventStats | null = null;
  private authService = inject(AuthService);
  private memberService = inject(MemberService);
  private toastCtrl = inject(ToastController);

  // --- Admin rebuild panel ----------------------------------------------
  // Only rendered for admins. rebuildHubStats re-checks admin status
  // server-side.
  public isAdmin = false;
  public rebuildRunning = false;
  public countsRunning = false;
  public rebuildSummary: string | null = null;
  /**
   * What to fix next, one line per kind of gap. Each unattributed event is
   * missing something specific, and the fix differs: see UnattributedReason.
   */
  public rebuildWorklist: string[] = [];

  public loading = true;
  public loadFailed = false;
  public stats: HubStats[] = [];

  public period: Period = ALL_TIME;
  public searchTerm = '';
  public view: HubsView = readStoredView();
  /** `hubs/{id}` of the signed-in user's own hub, or null. */
  private homeHubId: string | null = null;

  // Stored and recomputed on change because template getters run on every
  // change-detection pass, and these sort and reduce.
  public rows: HubRow[] = [];
  public periods: Period[] = [ALL_TIME];
  /** Hubs with activity in the period, ignoring the search. */
  public hubsInPeriod = 0;
  public totalObservations = 0;
  public totalEvents = 0;
  public totalParticipants = 0;
  public unattributedEvents = 0;

  async ngOnInit(): Promise<void> {
    await this.loadHomeHub();
    await this.load();
    await this.loadCard();
    await this.checkAdmin();
  }

  /**
   * Which hub the signed-in user belongs to, from their member record.
   *
   * Its own try/catch, and a failure only costs the pinning: a user whose
   * member doc cannot be read still gets the full list, in plain A-Z.
   */
  private async loadHomeHub(): Promise<void> {
    try {
      const uid = this.authService.getCurrentUserUid();
      if (!uid) return;
      const member = await this.memberService.getMemberRecord(uid);
      this.homeHubId = member?.hub ?? null;
    } catch (err) {
      console.warn('[hubs] could not read the member record for pinning', err);
      this.homeHubId = null;
    }
  }

  private async checkAdmin(): Promise<void> {
    try {
      this.isAdmin = await this.authService.isAdmin();
    } catch (err) {
      // Separate from the stats load so a failed check is logged and can be
      // told apart from "not an admin".
      console.warn('[hubs] admin check failed', err);
      this.isAdmin = false;
    }
  }

  /**
   * Rebuild hub attribution and rollups.
   *
   * One rule (story 7.2): an event counts for a hub when its iNat place is
   * the hub's inatPlaceId. Run Test first; the worklist says what to set.
   *
   * @param {boolean} dryRun - report without writing
   */
  async rebuild(dryRun: boolean): Promise<void> {
    if (this.rebuildRunning) return;
    this.rebuildRunning = true;
    this.rebuildSummary = null;
    this.rebuildWorklist = [];
    try {
      const r = await this.hubStatsService.rebuild(dryRun);

      // Full lists go to the console; they're only needed during hub setup.
      console.info('[hubs] rebuildHubStats result', r);
      console.table(r.attribution);
      console.info('[hubs] no place on the iNat project', r.unattributed.noPlace);
      console.info('[hubs] iNat places no hub claims (set as inatPlaceId, unless a pilot):');
      console.table(r.unclaimedPlaces);
      console.info('[hubs] places claimed by more than one hub:');
      console.table(r.conflicts);

      // r.hubs is the number of hub documents; count those that got events.
      const hubsWithEvents = new Set(r.attribution.map((a) => a.hubId)).size;
      const totalEvents = r.eventsAttributed + r.eventsUnattributed;
      this.rebuildSummary =
        `${dryRun ? 'Dry run: ' : ''}` +
        `${r.eventsAttributed} of ${totalEvents} events attributed ` +
        `to ${hubsWithEvents} of ${r.hubs} hubs. ` +
        `${r.staleRemoved} old attributions ${dryRun ? 'would be' : ''} removed. ` +
        'Full lists in the console.';

      const top = r.unclaimedPlaces.slice(0, 3)
        .map((p) => `${p.name || 'place ' + p.placeId} (${p.placeId}, ${p.events} events)`)
        .join('; ');
      this.rebuildWorklist = [
        r.conflicts.length ?
          `${r.conflicts.length} iNat places are set on more than one hub, so ` +
            'their events count for neither. Fix these first.' :
          '',
        r.unclaimedPlaces.length ?
          `${r.unattributed.unclaimedPlace.length} events are at iNat places ` +
            `no hub has. Largest: ${top}. Set inatPlaceId on the hub, ` +
            'unless it is a pilot.' :
          '',
        r.unattributed.noPlace.length ?
          `${r.unattributed.noPlace.length} events have no place on their ` +
            'iNat project. Set one in iNat to count them.' :
          '',
      ].filter((line) => line.length > 0);

      if (!dryRun) {
        this.hubStatsService.invalidate();
        await this.load();
      }
      await this.toast(this.rebuildSummary);
    } catch (err) {
      console.error('[hubs] rebuildHubStats failed', err);
      await this.toast('Rebuild failed. See console.');
    } finally {
      this.rebuildRunning = false;
    }
  }

  /**
   * Refetch every hub's iNaturalist figures now.
   *
   * The hourly schedule covers normal running; this is for proving a new
   * hub's place id, or a fresh deploy, without waiting for the hour.
   */
  async refreshCounts(): Promise<void> {
    if (this.countsRunning) return;
    this.countsRunning = true;
    try {
      const r = await this.hubStatsService.refreshCounts();
      console.info('[hubs] refreshHubCounts result', r);
      console.table(r.failures);
      const failed = r.hubsFailed ? ` ${r.hubsFailed} failed — see console.` : '';
      this.hubStatsService.invalidate();
      await this.load();
      await this.toast(
        `${r.hubsRefreshed} hubs refreshed from iNaturalist ` +
        `in ${r.requests} requests.${failed}`);
    } catch (err) {
      console.error('[hubs] refreshHubCounts failed', err);
      await this.toast('iNaturalist refresh failed. See console.');
    } finally {
      this.countsRunning = false;
    }
  }

  private async toast(message: string): Promise<void> {
    const t = await this.toastCtrl.create({ message, duration: 5000, position: 'top' });
    await t.present();
  }

  async doRefresh(event: CustomEvent): Promise<void> {
    this.hubStatsService.invalidate();
    this.eventStatsService.invalidate();
    await this.load();
    await this.loadCard();
    (event.target as HTMLIonRefresherElement).complete();
  }

  /**
   * Load the summary card for the running or most recent event anywhere.
   *
   * Silent on failure: this page's job is the hub list, and the card is a
   * header on top of it. `getEventStats` already returns null for an event
   * with no document, which is normal for one never fully synced or long
   * dormant.
   */
  private async loadCard(): Promise<void> {
    try {
      const all = await this.eventService.getEvents();
      this.cardEvent = pickCardEvent(all, new Date());
      this.cardStats = this.cardEvent ?
        await this.eventStatsService.getEventStats(this.cardEvent.slug) :
        null;
    } catch (err) {
      console.warn('[hubs] latest event card unavailable', err);
      this.cardEvent = undefined;
      this.cardStats = null;
    }
  }

  private async load(): Promise<void> {
    this.loading = true;
    this.loadFailed = false;
    try {
      this.stats = await this.hubStatsService.getHubStats();
      this.periods = this.derivePeriods();
      // A period from a previous load may no longer exist after a refresh.
      if (!this.periods.includes(this.period)) this.period = ALL_TIME;
    } catch (err) {
      // Rules rejection or offline read. Show an error, since an empty list
      // would suggest no hub has any activity.
      console.error('[hubs] failed to load hub stats', err);
      this.loadFailed = true;
      this.stats = [];
      this.periods = [ALL_TIME];
    } finally {
      this.loading = false;
      this.applyFilters();
    }
  }

  /**
   * Re-derive the rows and the headline figures.
   *
   * The hero counts the PERIOD, not the search. Two reasons: it is a summary
   * of the project for the selected year, which a search over hub names does
   * not change; and a hero that empties with the list takes the search box
   * up the page with it, which is the layout jump this avoids.
   */
  applyFilters(): void {
    this.rows = this.buildRows();
    const periodRows = this.buildRows(false);
    this.hubsInPeriod = periodRows.length;
    this.totalObservations = periodRows.reduce((sum, r) => sum + r.totals.observations, 0);
    this.totalEvents = periodRows.reduce((sum, r) => sum + r.totals.events, 0);
    this.totalParticipants = periodRows.reduce((sum, r) => sum + r.totals.participants, 0);
    // Whole-corpus figures, written identically onto every hub doc.
    this.unattributedEvents = this.stats[0]?.unattributedEvents ?? 0;
  }

  /** Periods for the segment: all-time, then every year with data, newest first. */
  private derivePeriods(): Period[] {
    const years = new Set<string>();
    for (const hub of this.stats) {
      for (const year of Object.keys(hub.byYear)) years.add(year);
    }
    return [ALL_TIME, ...[...years].sort().reverse()];
  }

  /**
   * Drop every filter and show the whole list again.
   *
   * The escape hatch from an empty result. Its own method rather than two
   * bindings in the template so that "show everything" stays one thing, and
   * so a future filter has one place to be reset from.
   */
  clearFilters(): void {
    this.searchTerm = '';
    this.period = ALL_TIME;
    this.applyFilters();
  }

  toggleView(): void {
    this.view = this.view === 'cards' ? 'list' : 'cards';
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, this.view);
    } catch {
      // Not persisted; the toggle still works for this visit.
    }
  }

  periodLabel(period: Period): string {
    return period === ALL_TIME ? 'All time' : period;
  }

  /** The totals for one hub under the selected period. */
  private totalsFor(hub: HubStats): HubTotals {
    if (this.period === ALL_TIME) return hub.totals;
    return hub.byYear[this.period] ?? {
      events: 0, observations: 0, species: 0, participants: 0, score: 0,
      topSpecies: null, rarestSpecies: null,
    };
  }

  /**
   * The rows, A-Z. Hubs with no activity in the selected period are dropped.
   *
   * Alphabetical, not ranked: the client asked for the hubs page to read as
   * somewhere to explore rather than a league table — "there's certainly a
   * desire to try and make it less competitive between the hubs" (call,
   * 2026-09-24). See planning/story 7.4.md.
   */
  private buildRows(applySearch = true): HubRow[] {
    const term = applySearch ? this.searchTerm.trim().toLowerCase() : '';

    const rows = this.stats
      .map((hub) => ({ hub, totals: this.totalsFor(hub) }))
      .filter(({ totals }) => totals.observations > 0 || totals.events > 0)
      .filter(({ hub }) => !term || hub.hubName.toLowerCase().includes(term))
      .map(({ hub, totals }) => ({ hubId: hub.hubId, hubName: hub.hubName, hub, totals }));

    return orderHubs(rows, this.homeHubId).map(({ hub, totals }) => ({
      hubId: hub.hubId,
      hubName: hub.hubName,
      totals,
      isHome: hub.hubId === this.homeHubId,
      // Full-width cards, so a larger anchor than the badge grid uses.
      circles: decorativeCircles(hub.hubId, { anchor: [80, 170], satellite: [24, 64] }),
      // Both species come from the selected period's totals.
      top: totals.topSpecies?.commonName?.trim() ?
        {
          name: totals.topSpecies.commonName.trim(),
          photo: toSmallVariant(totals.topSpecies.imageUrl),
        } :
        null,
      rarest: totals.rarestSpecies?.commonName?.trim() ?
        {
          name: totals.rarestSpecies.commonName.trim(),
          score: totals.rarestSpecies.score,
          photo: toSmallVariant(totals.rarestSpecies.imageUrl),
        } :
        null,
    }));
  }

  /**
   * The headline figure is observations. Species counts are per-hub
   * distinct-taxa unions, so summing them double-counts species found at
   * several hubs. Year buckets are computed server-side for the same reason.
   */
  /**
   * Hide a photo that fails to load. iNat photos can 404 once deleted or made
   * private after we cached the URL.
   *
   * @param {Event} event - the img error event
   */
  onPhotoError(event: Event): void {
    (event.target as HTMLImageElement).style.display = 'none';
  }

  trackByHubId(_index: number, row: HubRow): string {
    return row.hubId;
  }
}
