import { Component, Input } from '@angular/core';
import { ARROW_GLYPH } from '../stat-bar/stat-bar.component';

/** Who is being asked, which decides what the strip says. */
export type VerifyAudience = 'identifier' | 'owner';

/** shield-check, Heroicons v2 outline (MIT) — the set the guidelines name. */
const BADGE_GLYPH =
  'M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 ' +
  '0 3 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-' +
  '2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285Z';

/**
 * Records awaiting verification, as a prompt rather than a statistic.
 *
 * WHY IT EXISTS. The whole app counts research grade: a record scores nothing
 * until the community agrees on its identification. So a backlog is points a
 * hub or a participant has already earned and cannot see, and the only thing
 * that clears it is somebody looking.
 *
 * ONE LINE, on purpose. It began as three — a lead, an explanation and an
 * action — which was heavier than the row of figures it sits under. The
 * explanation it lost was the useful half of it, and the piece a participant
 * can misread: that somebody ELSE has to agree with the ID. That belongs in
 * the badge help modal (story 8.3), not in a strip.
 *
 * WORDING is the client's own — "awaiting verification". Noted, and
 * overruled: iNat's needs_id set includes records identifiable only to genus,
 * which will never reach research grade however long anyone looks, so the
 * phrase promises a little more than the figure can deliver.
 */
@Component({
  selector: 'app-verify-strip',
  templateUrl: './verify-strip.component.html',
  styleUrls: ['./verify-strip.component.scss'],
  standalone: false,
})
export class VerifyStripComponent {
  /** Undefined means we do not know — which is not the same as none. */
  @Input() public count?: number;
  @Input() public href = '';
  @Input() public audience: VerifyAudience = 'identifier';
  /** Four-digit year, when the page is filtered to one. */
  @Input() public period?: string;

  public readonly badge = BADGE_GLYPH;
  public readonly arrow = ARROW_GLYPH;

  /**
   * Three states, and `0` is the one that gets lost.
   *
   * `*ngIf="count"` would hide "everything here has an agreed ID" and look
   * right in every fixture where the count is non-zero. Hence the explicit
   * type check rather than truthiness.
   */
  get state(): 'hidden' | 'settled' | 'waiting' {
    if (typeof this.count !== 'number') return 'hidden';
    return this.count > 0 ? 'waiting' : 'settled';
  }

  /**
   * "records" or "record", with the year when the page is filtered.
   *
   * The same sentence for both audiences. "31 of your records" was tried and
   * wrapped to two lines at 390px, which defeats a one-line strip — and on a
   * screen where every other figure is already the participant's own, "your"
   * said nothing the context did not. The aria-label still says whose they
   * are, because a screen reader can arrive at this line cold.
   */
  get lead(): string {
    const noun = this.count === 1 ? 'record' : 'records';
    const when = this.period ? ` from ${this.period}` : '';
    return `${noun}${when} awaiting verification`;
  }

  /**
   * Only ever read aloud now that the strip is one line. The visible arrow
   * says "this opens somewhere else"; a screen reader needs the words.
   */
  get action(): string {
    return this.audience === 'owner' ?
      'See them on iNaturalist' :
      'Open the Identify tool';
  }

  get settledText(): string {
    const when = this.period ? ` from ${this.period}` : '';
    return this.audience === 'owner' ?
      `All your records${when} are verified.` :
      `Every record${when} here is verified.`;
  }
}
