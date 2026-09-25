import { Component, OnInit, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { StatItem } from 'src/app/components/stat-bar/stat-bar.component';
import { HubStats, HubTotals, InatCounts, inatListUrl } from 'src/app/models/hub-stats';
import { HubStatsService } from 'src/app/services/hub-stats/hub-stats.service';
import { toSmallVariant } from 'src/app/utils/inat-photo';
import { DecorativeCircle, decorativeCircles } from 'src/app/utils/decorative-circles';

/** `'all'` or a four-digit year. */
type Period = string;

const ALL_TIME: Period = 'all';

const EMPTY_TOTALS: HubTotals = {
  events: 0, observations: 0, species: 0, participants: 0, score: 0,
  topSpecies: null, rarestSpecies: null,
};

/**
 * One hub's own page, reached by tapping its card.
 *
 * Lives OUTSIDE the home tab bar (routed at the root, like `profile`) because
 * the three tabs no longer describe where you are once you are inside a
 * single hub.
 *
 * The figures come from iNaturalist rather than from our rollups, so that
 * tapping one opens a list that agrees with it. See planning/story 7.3.md.
 */
@Component({
  selector: 'app-hub',
  templateUrl: './hub.page.html',
  styleUrls: ['./hub.page.scss'],
  standalone: false,
})
export class HubPage implements OnInit {
  private route = inject(ActivatedRoute);
  private hubStatsService = inject(HubStatsService);

  public loading = true;
  public loadFailed = false;
  public notFound = false;

  public hub: HubStats | null = null;
  public period: Period = ALL_TIME;
  public periods: Period[] = [ALL_TIME];
  public stats: StatItem[] = [];
  public top: { name: string; photo: string | null; score?: number } | null = null;
  /** Bubbles on the blue panel, stable per hub. */
  public circles: DecorativeCircle[] = [];
  public rarest: { name: string; score: number; photo: string | null } | null = null;

  /**
   * Whether the figures came from iNaturalist. False means we are showing
   * our own totals instead, and nothing links out — see the template.
   */
  public fromInat = false;

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  async doRefresh(event: CustomEvent): Promise<void> {
    this.hubStatsService.invalidate();
    await this.load();
    (event.target as HTMLIonRefresherElement).complete();
  }

  private async load(): Promise<void> {
    this.loading = true;
    this.loadFailed = false;
    this.notFound = false;
    const hubId = this.route.snapshot.paramMap.get('hubId');
    try {
      const all = await this.hubStatsService.getHubStats();
      this.hub = all.find((h) => h.hubId === hubId) ?? null;
      // A hub id that isn't in the collection is a stale link or a hub with
      // no stats doc yet, which is a different thing from a failed read.
      this.notFound = this.hub === null;
      // Seeded on the hub id, so every hub's panel is its own but never
      // reshuffles between visits.
      // Same weight as the hub cards use, now the panel is the same blue.
      // The 0.25 cap that was here went with the deeper ground; see the
      // contrast note at the end of planning/story 7.3.md.
      this.circles = hubId ?
        decorativeCircles(hubId, { anchor: [80, 150], satellite: [22, 56] }) :
        [];
      this.periods = this.derivePeriods();
      if (!this.periods.includes(this.period)) this.period = ALL_TIME;
    } catch (err) {
      console.error('[hub] failed to load hub stats', err);
      this.loadFailed = true;
      this.hub = null;
    } finally {
      this.loading = false;
      this.applyPeriod();
    }
  }

  /**
   * All-time, then every year either source has data for.
   *
   * Unioned because the two disagree by design: iNat knows about records made
   * at the hub's place outside any event we attributed, so it can hold a year
   * our rollups have never heard of.
   *
   * @return {Period[]} periods for the segment, newest year first
   */
  private derivePeriods(): Period[] {
    const years = new Set<string>([
      ...Object.keys(this.hub?.byYear ?? {}),
      ...Object.keys(this.hub?.inat?.byYear ?? {}),
    ]);
    return [ALL_TIME, ...[...years].sort().reverse()];
  }

  /** Recompute the row and the highlights for the selected period. */
  applyPeriod(): void {
    const totals = this.totalsFor();
    const counts = this.countsFor();
    this.fromInat = counts !== null;
    this.stats = this.buildStats(totals, counts);

    this.top = totals.topSpecies?.commonName?.trim() ?
      {
        name: totals.topSpecies.commonName.trim(),
        photo: toSmallVariant(totals.topSpecies.imageUrl),
        score: totals.topSpecies.score,
      } :
      null;
    this.rarest = totals.rarestSpecies?.commonName?.trim() ?
      {
        name: totals.rarestSpecies.commonName.trim(),
        score: totals.rarestSpecies.score,
        photo: toSmallVariant(totals.rarestSpecies.imageUrl),
      } :
      null;
  }

  /** Our own rollup for the selected period. */
  private totalsFor(): HubTotals {
    if (!this.hub) return EMPTY_TOTALS;
    if (this.period === ALL_TIME) return this.hub.totals;
    return this.hub.byYear[this.period] ?? EMPTY_TOTALS;
  }

  /** iNaturalist's figures for the selected period, or null if unavailable. */
  private countsFor(): InatCounts | null {
    const inat = this.hub?.inat;
    if (!inat) return null;
    if (this.period === ALL_TIME) return inat.totals ?? null;
    return inat.byYear?.[this.period] ?? null;
  }

  /**
   * The five figures.
   *
   * Records, species and people come from iNaturalist and link to the list
   * they count. Rarity points and events are ours — iNat has no view of
   * either — so they never link. When iNat's figures are missing the first
   * three fall back to our own AND drop their links, because an unlinked
   * figure that differs slightly is survivable and a linked one that
   * disagrees with what it opens is not.
   *
   * @param {HubTotals} totals - our rollup for the period
   * @param {InatCounts | null} counts - iNat's figures, when we have them
   * @return {StatItem[]} the row
   */
  private buildStats(totals: HubTotals, counts: InatCounts | null): StatItem[] {
    const placeId = this.hub?.inat?.placeId;
    const year = this.period === ALL_TIME ? undefined : this.period;
    const link = (species?: boolean): string | undefined =>
      counts && placeId ? inatListUrl({ placeId, year, species }) : undefined;

    return [
      {
        icon: 'records',
        value: counts ? counts.records : totals.observations,
        label: 'records',
        href: link(),
      },
      {
        icon: 'species',
        value: counts ? counts.species : totals.species,
        label: 'species',
        href: link(true),
      },
      { icon: 'points', value: totals.score, label: 'rarity points' },
      {
        icon: 'people',
        value: counts ? counts.people : totals.participants,
        label: 'people',
        href: link(),
      },
      {
        icon: 'events',
        value: totals.events,
        label: totals.events === 1 ? 'event' : 'events',
      },
    ];
  }

  periodLabel(period: Period): string {
    return period === ALL_TIME ? 'All time' : period;
  }

  /**
   * Hide a photo that fails to load. iNat photos can 404 once deleted or made
   * private after we cached the URL.
   *
   * @param {Event} event - the img error event
   */
  onPhotoError(event: Event): void {
    (event.target as HTMLImageElement).style.display = 'none';
  }
}
