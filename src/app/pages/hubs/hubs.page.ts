import { Component, OnInit, inject } from '@angular/core';
import { DecorativeCircle, decorativeCircles } from 'src/app/utils/decorative-circles';
import { ToastController } from '@ionic/angular';
import { HubStats, HubTotals } from 'src/app/models/hub-stats';
import { AuthService } from 'src/app/services/auth/auth.service';
import { HubStatsService } from 'src/app/services/hub-stats/hub-stats.service';

/** One card: a hub reduced to the selected period. */
interface HubRow {
  hubId: string;
  hubName: string;
  totals: HubTotals;
  /** 1-based position under the current filter. */
  rank: number;
  /** Decorative background circles, stable per hub. */
  circles: DecorativeCircle[];
  /** Most-recorded species for the selected period, or null. */
  top: { name: string; photo: string | null } | null;
  /** Rarest find for the selected period, or null. */
  rarest: { name: string; score: number; photo: string | null } | null;
}

/**
 * Ask iNaturalist for a larger variant of a taxon photo.
 *
 * Stored URLs are usually `square` (75px), which looks soft in a 44px circle
 * on high-density screens. `small` (240px) is sharp enough and much lighter
 * than `large`.
 *
 * @param {string | null} url - stored photo URL
 * @return {string | null} the small variant, or the input unchanged
 */
function toSmallVariant(url: string | null): string | null {
  if (!url) return null;
  return url.replace(/\/(square|small|medium|large|original)\.(\w+)(?=$|\?)/i, '/small.$2');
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
 * Hub stats, ranked by observations.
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
  private authService = inject(AuthService);
  private toastCtrl = inject(ToastController);

  // --- Admin rebuild panel ----------------------------------------------
  // Only rendered for admins. rebuildHubStats re-checks admin status
  // server-side.
  public isAdmin = false;
  public rebuildRunning = false;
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

  // Stored and recomputed on change because template getters run on every
  // change-detection pass, and these sort and reduce.
  public rows: HubRow[] = [];
  public periods: Period[] = [ALL_TIME];
  public totalObservations = 0;
  public totalEvents = 0;
  public totalParticipants = 0;
  public unattributedEvents = 0;

  async ngOnInit(): Promise<void> {
    await this.load();
    await this.checkAdmin();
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

  private async toast(message: string): Promise<void> {
    const t = await this.toastCtrl.create({ message, duration: 5000, position: 'top' });
    await t.present();
  }

  async doRefresh(event: CustomEvent): Promise<void> {
    this.hubStatsService.invalidate();
    await this.load();
    (event.target as HTMLIonRefresherElement).complete();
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

  /** Re-derive the ranked rows and headline figures. */
  applyFilters(): void {
    this.rows = this.buildRows();
    this.totalObservations = this.rows.reduce((sum, r) => sum + r.totals.observations, 0);
    this.totalEvents = this.rows.reduce((sum, r) => sum + r.totals.events, 0);
    this.totalParticipants = this.rows.reduce((sum, r) => sum + r.totals.participants, 0);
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

  /** The ranked rows. Hubs with no activity in the selected period are dropped. */
  private buildRows(): HubRow[] {
    const term = this.searchTerm.trim().toLowerCase();

    const rows = this.stats
      .map((hub) => ({ hub, totals: this.totalsFor(hub) }))
      .filter(({ totals }) => totals.observations > 0 || totals.events > 0)
      .filter(({ hub }) => !term || hub.hubName.toLowerCase().includes(term))
      .sort((a, b) =>
        b.totals.observations - a.totals.observations ||
        a.hub.hubName.localeCompare(b.hub.hubName));

    // Rank within the filtered set, so a search showing three hubs numbers
    // them 1-3.
    return rows.map(({ hub, totals }, index) => ({
      hubId: hub.hubId,
      hubName: hub.hubName,
      totals,
      rank: index + 1,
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
