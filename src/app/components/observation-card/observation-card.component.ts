import { Component, Input, inject } from '@angular/core';
import { FirebaseObservation } from 'src/app/models/firebase-observation.model';
import { UkScoreService } from 'src/app/services/uk-score/uk-score.service';
import { RarityDatasetService } from 'src/app/services/rarity-dataset/rarity-dataset.service';

@Component({
    selector: 'app-observation-card',
    templateUrl: './observation-card.component.html',
    styleUrls: ['./observation-card.component.scss'],
    standalone: false
})
export class ObservationCardComponent {
  private ukScoreService = inject(UkScoreService);
  private rarityDataset = inject(RarityDatasetService);


  @Input() public isGuide: boolean = false;
  @Input() public observation: FirebaseObservation | null = null;
  @Input() public verify: boolean = false;

  public openInat() {
    if (!this.observation?.inatUrl) return;
    window.open(this.observation.inatUrl, '_blank', 'noopener');
  }

  get ukCount(): number {
    return this.observation ? this.ukScoreService.getUkCount(this.observation.taxonId) ?? 0 : 0;
  }

  /**
   * Rarity points for this observation's taxon on the 1-100 scale, matching
   * the cloud-function aggregation in `syncObservations`.
   */
  get score(): number {
    return this.rarityDataset.pointsForTaxon(this.observation?.taxonId ?? null);
  }
}
