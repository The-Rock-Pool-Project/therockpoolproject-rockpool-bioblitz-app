import { Component, Input, inject } from '@angular/core';
import { FirebaseObservation, inatObservationUrl } from 'src/app/models/firebase-observation.model';
import { AppEvent } from 'src/app/models/event-domain';
import { UkScoreService } from 'src/app/services/uk-score/uk-score.service';
import { RarityDatasetService } from 'src/app/services/rarity-dataset/rarity-dataset.service';
import { ShareService } from 'src/app/services/share/share.service';
import { UserService } from 'src/app/services/user/user.service';

@Component({
    selector: 'app-observation-card',
    templateUrl: './observation-card.component.html',
    styleUrls: ['./observation-card.component.scss'],
    standalone: false
})
export class ObservationCardComponent {
  private ukScoreService = inject(UkScoreService);
  private rarityDataset = inject(RarityDatasetService);
  private shareService = inject(ShareService);
  private userService = inject(UserService);


  @Input() public isGuide: boolean = false;
  @Input() public observation: FirebaseObservation | null = null;
  @Input() public verify: boolean = false;
  /** Supplies the event title, hashtag and slug to a share. */
  @Input() public event: AppEvent | undefined;

  /** Guards against a double tap kicking off two renders. */
  public isSharing = false;

  /** Public iNat page for this record, also used by shares. */
  get inatUrl(): string | null {
    return this.observation?.id ? inatObservationUrl(this.observation.id) : null;
  }

  public openInat() {
    if (!this.observation?.inatUrl) return;
    window.open(this.observation.inatUrl, '_blank', 'noopener');
  }

  /**
   * Whether this record is the signed-in user's own. Not derived from
   * `canShare`, which also depends on the `sharing.ownRecordsOnly` flag.
   */
  get isOwnRecord(): boolean {
    return this.userService.isOwnObservation(this.observation?.userId);
  }

  /**
   * Research grade on iNaturalist.
   *
   * Keyed off `actualScore` being PRESENT, not truthy. The sync writes null
   * when a record is not research grade and the points value when it is, so
   * zero is a real, verified score for any taxon outside the bundled rarity
   * dataset (fallbackUnknown became 0 on 2026-10-08). The truthiness test
   * this replaces labelled every one of those records "Unverified".
   *
   * `!= null` so a document written before the field existed reads as
   * unverified rather than throwing the chip off.
   */
  get isVerified(): boolean {
    return this.observation?.actualScore != null;
  }

  /** Hidden in the guide and verification views. */
  get canShare(): boolean {
    if (this.isGuide || this.verify) return false;
    return this.shareService.canShareObservation(this.observation);
  }

  /** The card is a link, so stop the event or sharing also navigates away. */
  public async share(ev: Event) {
    ev.preventDefault();
    ev.stopPropagation();
    if (!this.observation || this.isSharing) return;

    this.isSharing = true;
    try {
      await this.shareService.shareObservation(this.observation, this.event, this.score);
    } finally {
      this.isSharing = false;
    }
  }

  get ukCount(): number {
    return this.observation ? this.ukScoreService.getUkCount(this.observation.taxonId) ?? 0 : 0;
  }

  /**
   * Rarity points. Prefers the persisted `observation.score` so the card
   * matches the league table; live lookup is for legacy docs without one.
   *
   * Presence, not truth, for the same reason as `isVerified`: a persisted 0
   * is the right answer for a taxon outside the dataset, and treating it as
   * missing sent the card to the live lookup for a value it already had.
   */
  get score(): number {
    const persisted = this.observation?.score;
    if (typeof persisted === 'number') return persisted;
    return this.rarityDataset.pointsForTaxon(
      this.observation?.taxonId ?? null,
      this.observation?.taxonRank ?? null,
      this.observation?.taxonAncestry ?? null,
      this.isVerified,
    );
  }
}
