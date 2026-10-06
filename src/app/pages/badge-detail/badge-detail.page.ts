import { Component, inject, Input } from '@angular/core';
import { ModalController } from '@ionic/angular';
import {
  AGREED_NOTE,
  BadgeProgress,
  TIER_NAMES,
  TIERS_PER_BADGE,
} from 'src/app/models/badges';

/** One step of the bronze / silver / gold row. */
export interface TierStep {
  /** 1, 2 or 3. */
  tier: number;
  /** "Bronze", "Silver", "Gold". */
  name: string;
  /** What it takes, already grouped: "10,000 points". */
  requirement: string;
  /** Whether the participant holds it. */
  held: boolean;
  /**
   * What to pass the mark as its `tier`.
   *
   * The whole trick of this row: a step the participant has NOT reached is
   * rendered at tier 0, which is the mark's existing muted state. So three
   * marks show the ladder without BadgeMarkComponent learning anything new.
   */
  markTier: number;
}

/**
 * "How do I earn this?" — the detail modal for one badge.
 *
 * Story 8.3, asked for by Ben Holt on 2026-09-24: "somewhere in this section
 * that information ... so if somebody was interested in what they actually
 * need to do". Opened by tapping a badge card on the Achievements screen.
 *
 * It RENDERS THE BADGE IT IS GIVEN and derives nothing. The card hands over
 * the same `BadgeProgress` it drew itself from, so the modal cannot show a
 * tier the card behind it disagrees with.
 */
@Component({
  selector: 'app-badge-detail',
  templateUrl: './badge-detail.page.html',
  styleUrls: ['./badge-detail.page.scss'],
  standalone: false,
})
export class BadgeDetailPage {
  /** Set via componentProps by whoever opens the modal. */
  @Input() badge!: BadgeProgress;

  public readonly agreedNote = AGREED_NOTE;

  private modalCtrl = inject(ModalController);

  /**
   * The three tiers, as a row.
   *
   * @return one entry per tier, bronze first
   */
  get steps(): TierStep[] {
    const held = this.badge?.tier ?? 0;
    const thresholds = this.badge?.thresholds ?? [0, 0, 0];

    return [1, 2, 3].slice(0, TIERS_PER_BADGE).map((tier) => ({
      tier,
      name: TIER_NAMES[tier],
      // Short unit where there is one: three columns share the box width,
      // and "10,000 points" wraps where "10,000 pts" does not.
      requirement: `${thresholds[tier - 1].toLocaleString('en-GB')} ` +
        `${this.badge.unitShort ?? this.badge.unit}`,
      held: held >= tier,
      // Unreached steps fall back to the mark's muted state.
      markTier: held >= tier ? tier : 0,
    }));
  }

  /**
   * The line under the row: where they are, and what is left.
   *
   * @return a sentence, or the gold one when there is nothing left to earn
   */
  get standing(): string {
    const b = this.badge;
    if (!b) return '';
    if (b.gold) return `You have all three tiers. ${b.progressText}.`;

    const left = b.remaining.toLocaleString('en-GB');
    const unit = b.remaining === 1 ? b.one : b.unit;
    return `${b.progressText}. ${left} more ${unit} for ${b.nextTier}.`;
  }

  /** @return resolves once the modal has gone */
  closeModal(): Promise<boolean> {
    return this.modalCtrl.dismiss();
  }
}
