import { Component, Input } from '@angular/core';
import { AppEvent } from 'src/app/models/event-domain';
import { EventStats, isLive } from 'src/app/models/event-stats';

/** One figure in the card's footer: a number and what it counts. */
export interface CardFigure {
  value: number;
  label: string;
}

/**
 * The "Latest BioBlitz" card: a photo, a date, and four headline figures for
 * the running event, or the most recent one if nothing is live.
 *
 * Presentational. The page decides which event to show and fetches its
 * figures; this renders them. That split is what lets the awkward part, the
 * picking, be tested without a DOM (see models/event-stats.ts).
 *
 * WHOSE NUMBERS, because the card has to be honest about it: records,
 * species and people come straight from iNaturalist, so they match the
 * event's project page and INCLUDE people who never used the app. Rarity
 * points is ours and counts only scored, research-grade records from
 * participants in a team. At Kilve those bases differed by 65 against 11,
 * which is why the disclaimer is part of the card and not an afterthought.
 */
@Component({
  selector: 'app-latest-bioblitz',
  templateUrl: './latest-bioblitz.component.html',
  styleUrls: ['./latest-bioblitz.component.scss'],
  standalone: false,
})
export class LatestBioblitzComponent {
  @Input() event?: AppEvent;
  @Input() stats?: EventStats | null;

  /** Injected so tests can pin "now" rather than racing the clock. */
  @Input() now: Date = new Date();

  get isLiveNow(): boolean {
    return !!this.event && isLive(this.event, this.now);
  }

  get photoUrl(): string | undefined {
    return this.event?.headerImageUrl || this.event?.iconUrl;
  }

  get resultsLink(): unknown[] {
    return ['/event', this.event?.slug ?? '', 'results'];
  }

  /**
   * The footer figures, as plain text.
   *
   * No icons: the at-a-glance row directly above this card on both pages is
   * already a row of coloured icon chips, and repeating that made the two
   * read as the same component twice.
   *
   * `species` is DROPPED rather than shown as zero when iNaturalist could not
   * be asked. A zero there would claim the event found no species, which is a
   * different statement from not knowing.
   */
  get figures(): CardFigure[] {
    const s = this.stats;
    if (!s) return [];
    const items: CardFigure[] = [
      { value: s.records, label: s.records === 1 ? 'record' : 'records' },
    ];
    if (typeof s.species === 'number') {
      items.push({ value: s.species, label: 'species' });
    }
    items.push(
      { value: s.score, label: 'rarity points' },
      { value: s.people, label: s.people === 1 ? 'person' : 'people' },
    );
    return items;
  }

  /** Hidden entirely when there is nothing to say, rather than showing zeroes. */
  get visible(): boolean {
    return !!this.event && !!this.stats;
  }

  onPhotoError(ev: Event): void {
    (ev.target as HTMLImageElement).style.display = 'none';
  }
}
