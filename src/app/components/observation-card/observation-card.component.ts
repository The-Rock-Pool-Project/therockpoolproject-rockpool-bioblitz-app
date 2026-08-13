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

  /** Public iNat page for this record — the same URL a share links to. */
  get inatUrl(): string | null {
    return this.observation?.id ? inatObservationUrl(this.observation.id) : null;
  }

  public openInat() {
    if (!this.observation?.inatUrl) return;
    window.open(this.observation.inatUrl, '_blank', 'noopener');
  }

  /**
   * Whether this record is the signed-in user's own.
   *
   * Deliberately not derived from `canShare`: that also depends on the
   * `sharing.ownRecordsOnly` flag, so if sharing is ever widened to all
   * records it would start calling everyone's records "yours".
   */
  get isOwnRecord(): boolean {
    return this.userService.isOwnObservation(this.observation?.userId);
  }

  /**
   * Share control shows only on the viewer's own records, and never in the
   * guide or the verification queues where the card is doing another job.
   */
  get canShare(): boolean {
    if (this.isGuide || this.verify) return false;
    return this.shareService.canShareObservation(this.observation);
  }

  /**
   * The whole card is a link to iNaturalist, so the tap must be stopped dead
   * here or sharing also navigates away.
   */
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
   * Rarity points for this observation's taxon. Prefer the persisted
   * `observation.score` (the value sync wrote, computed with the rank-aware
   * parent walk for subspecies/variety/complex) so the card always matches
   * the league-table number. Fall back to a live lookup only when the
   * persisted value is missing (legacy obs docs).
   */
  get score(): number {
    const persisted = this.observation?.score;
    if (typeof persisted === 'number' && persisted > 0) return persisted;
    return this.rarityDataset.pointsForTaxon(
      this.observation?.taxonId ?? null,
      this.observation?.taxonRank ?? null,
      this.observation?.taxonAncestry ?? null,
    );
  }
}
