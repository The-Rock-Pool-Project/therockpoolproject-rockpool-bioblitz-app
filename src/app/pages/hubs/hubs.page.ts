import { Component, OnInit, inject } from '@angular/core';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { ToastController } from '@ionic/angular';
import { HubStats, HubTotals } from 'src/app/models/hub-stats';
import { AuthService } from 'src/app/services/auth/auth.service';
import { HubStatsService } from 'src/app/services/hub-stats/hub-stats.service';

/** What `rebuildHubStats` returns. Server shape: functions/src/hubStats.ts. */
interface RebuildResult {
  dryRun: boolean;
  hubs: number;
  eventsAttributed: number;
  eventsUnattributed: number;
  eventsExcluded: number;
  excluded: string[];
  unclaimedPlaces: Array<{ placeId: number; name: string; events: number }>;
  bySource: Record<string, number>;
  attribution: Array<{ slug: string; hubId: string; source: string }>;
  unattributed: string[];
  participantCheck: {
    testable: number;
    agreed: number;
    agreementRate: number | null;
    disagreements: Array<{
      slug: string; resolvedHubId: string; resolvedSource: string;
      participantHubId: string; share: number; declaring: number;
    }>;
    attributedByParticipants: Array<{
      slug: string; hubId: string; share: number; margin: number; declaring: number;
    }>;
    multiHubSuppressed: Array<{ slug: string; wouldHaveBeen: string; share: number }>;
  };
}

/** One card: a hub reduced to the selected period. */
interface HubRow {
  hubId: string;
  hubName: string;
  totals: HubTotals;
  /** 1-based position under the current filter. */
  rank: number;
  /** Most-recorded species for the selected period, or null. */
  top: { name: string; photo: string | null } | null;
  /** Rarest find for the selected period, or null. */
  rarest: { name: string; score: number; photo: string | null } | null;
}

/**
 * Ask iNaturalist for a larger variant of a taxon photo.
 *
 * Stored URLs are usually `square` (75px), which is soft in a 44px circle on
 * a 2x or 3x screen. `small` is 240px — sharp at that size without pulling a
 * 1024px `large` ten times over on a phone. (share-image.ts has the same
 * trick at `large`, because a 1080px share card genuinely needs it.)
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

/**
 * Hub stats. Ranked by observations — the story fixed a single metric rather
 * than offering a toggle, and observations is the figure every hub lead
 * already tracks.
 *
 * All filtering is client-side: the whole `hubStats` collection is ~10 small
 * documents, so re-querying per filter change would cost reads and latency
 * for no benefit.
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
  private functions = inject(Functions);
  private toastCtrl = inject(ToastController);

  // --- Admin rebuild panel ----------------------------------------------
  // Only rendered for admins (an admins/{iNatLogin} doc). rebuildHubStats
  // re-checks that server-side, so this is convenience, not a boundary.
  public isAdmin = false;
  public rebuildRunning = false;
  public rebuildSummary: string | null = null;
  /** Backtest readout — the basis for trusting the participant-majority route. */
  public participantCheck: string | null = null;
  /** Worklist for hubs/*.inatPlaceId, from the dry run. */
  public unclaimedPlaces: string | null = null;

  public loading = true;
  public loadFailed = false;
  public stats: HubStats[] = [];

  public period: Period = ALL_TIME;
  public searchTerm = '';

  // Derived state is recomputed on change rather than exposed as getters:
  // Angular calls a template getter on every change-detection pass, and these
  // sort and reduce. Cheap at ten hubs, but the habit is what matters.
  public rows: HubRow[] = [];
  public periods: Period[] = [ALL_TIME];
  public totalObservations = 0;
  public totalEvents = 0;
  public totalParticipants = 0;
  public unattributedEvents = 0;
  public excludedEvents = 0;

  async ngOnInit(): Promise<void> {
    await this.load();
    await this.checkAdmin();
  }

  private async checkAdmin(): Promise<void> {
    try {
      this.isAdmin = await this.authService.isAdmin();
    } catch (err) {
      // Kept separate from the stats load: "not an admin" and "the admin
      // check failed" must not look the same, which is the bug that cost
      // several rounds of debugging on the force-sync panel.
      console.warn('[hubs] admin check failed', err);
      this.isAdmin = false;
    }
  }

  /**
   * Rebuild hub attribution and rollups.
   *
   * Dry run first, always. Attribution is partly inferred from event slugs,
   * so `dryRun` reports what it WOULD write — the unattributed list is how
   * you find which hubs need an `aliases` entry before committing.
   *
   * @param {boolean} dryRun - report without writing
   */
  async rebuild(dryRun: boolean): Promise<void> {
    if (this.rebuildRunning) return;
    this.rebuildRunning = true;
    this.rebuildSummary = null;
    this.participantCheck = null;
    this.unclaimedPlaces = null;
    try {
      const call = httpsCallable<{ dryRun: boolean }, RebuildResult>(
        this.functions,
        'rebuildHubStats',
      );
      const res = await call({ dryRun });
      const r = res.data;

      // The full lists go to the console rather than the page: they are ~219
      // rows, and they are read once while setting hubs up, not by users.
      console.info('[hubs] rebuildHubStats result', r);
      console.table(r.attribution);
      console.info('[hubs] unattributed events', r.unattributed);
      console.info('[hubs] excluded (national/festival)', r.excluded);
      // The worklist for hubs/*.inatPlaceId — the single highest-value thing
      // to act on when place_id attribution is coming up empty.
      console.info('[hubs] iNat places no hub claims — set these as inatPlaceId:');
      console.table(r.unclaimedPlaces);
      console.info('[hubs] participant-majority backtest', r.participantCheck);
      console.table(r.participantCheck.disagreements);
      console.table(r.participantCheck.attributedByParticipants);
      console.table(r.participantCheck.multiHubSuppressed);

      // Where a place_id already decided the hub, how often did the
      // participant majority agree? That rate is the measured precision of
      // the participant route, and the only honest reason to trust it on
      // events nothing else can attribute.
      const pc = r.participantCheck;
      this.participantCheck = pc.agreementRate === null ?
        'Participant check: nothing testable — no event had both a firm ' +
          'attribution and a confident participant majority.' :
        `Participant check: agrees with place_id/slug on ` +
          `${Math.round(pc.agreementRate * 100)}% of ${pc.testable} testable events ` +
          `(${pc.disagreements.length} disagreed). ` +
          `${pc.attributedByParticipants.length} events attributed this way, ` +
          `${pc.multiHubSuppressed.length} national/festival votes ignored.`;

      const sources = Object.entries(r.bySource)
        .filter(([, n]) => n > 0)
        .map(([k, n]) => `${n} by ${k}`)
        .join(', ');
      // Spell out the denominators. An earlier version read "21 events across
      // 2 hubs", where 2 was the number of hub DOCUMENTS, not the number that
      // received any events — it read as though the events were spread over
      // two hubs when they had all landed on one.
      const hubsWithEvents = new Set(r.attribution.map((a) => a.hubId)).size;
      const totalEvents =
        r.eventsAttributed + r.eventsUnattributed + r.eventsExcluded;
      this.rebuildSummary =
        `${dryRun ? 'Dry run: ' : ''}` +
        `${r.eventsAttributed} of ${totalEvents} events attributed, ` +
        `landing on ${hubsWithEvents} of ${r.hubs} hubs (${sources}); ` +
        `${r.eventsUnattributed} unattributed, ` +
        `${r.eventsExcluded} excluded as national/festival. ` +
        'Full lists in the console.';

      // Surfaced on the page, not just the console: when place_id attributes
      // nothing, this is the fix, and it should not need a devtools window
      // to find.
      const top = r.unclaimedPlaces.slice(0, 3)
        .map((p) => `${p.name || 'place ' + p.placeId} (${p.placeId}) — ${p.events}`)
        .join('; ');
      this.unclaimedPlaces = r.unclaimedPlaces.length ?
        `${r.unclaimedPlaces.length} iNat places aren't on any hub. Setting ` +
          `inatPlaceId on the matching hub would firm up the biggest: ${top}.` :
        null;

      if (!dryRun) {
        this.hubStatsService.invalidate();
        await this.load();
      }
      await this.toast(this.rebuildSummary);
    } catch (err) {
      console.error('[hubs] rebuildHubStats failed', err);
      await this.toast('Rebuild failed — see console.');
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
      // A rules rejection or an offline read both land here. Say so rather
      // than rendering an empty list, which reads as "no hubs have any
      // activity" — a very different and wrong message.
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
    this.excludedEvents = this.stats[0]?.excludedEvents ?? 0;
  }

  /**
   * Periods offered by the segment: every year any hub has data for, newest
   * first, plus all-time. Derived rather than hardcoded so a new season needs
   * no code change.
   */
  private derivePeriods(): Period[] {
    const years = new Set<string>();
    for (const hub of this.stats) {
      for (const year of Object.keys(hub.byYear)) years.add(year);
    }
    return [ALL_TIME, ...[...years].sort().reverse()];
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
   * The ranked rows. Hubs with no activity in the selected period are dropped
   * rather than shown as empty bars — a list of zeroes buries the hubs that
   * did something.
   */
  private buildRows(): HubRow[] {
    const term = this.searchTerm.trim().toLowerCase();

    const rows = this.stats
      .map((hub) => ({ hub, totals: this.totalsFor(hub) }))
      .filter(({ totals }) => totals.observations > 0 || totals.events > 0)
      .filter(({ hub }) => !term || hub.hubName.toLowerCase().includes(term))
      .sort((a, b) =>
        b.totals.observations - a.totals.observations ||
        a.hub.hubName.localeCompare(b.hub.hubName));

    // Rank is position within the FILTERED set, so a search showing three
    // hubs numbers them 1-3 rather than leaking their all-time positions.
    return rows.map(({ hub, totals }, index) => ({
      hubId: hub.hubId,
      hubName: hub.hubName,
      totals,
      rank: index + 1,
      // One species each way, not a table of five. Both come from the
      // SELECTED period's bundle, so switching to 2025 changes the creatures
      // along with the numbers.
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
   * The headline figure is observations, deliberately NOT species.
   *
   * Species counts are distinct-taxa unions computed per hub, so adding them
   * up double-counts every species found at more than one hub. Observations
   * are additive; species are not. Same reason the year buckets are computed
   * server-side rather than summed from the all-time figures here.
   */
  /**
   * Hide a photo that fails to load rather than leaving a broken-image glyph.
   *
   * iNat photo URLs do 404 — a photo can be deleted or made private after we
   * cached its address — and a broken icon inside a circle looks like a bug
   * in the page rather than a missing picture.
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
