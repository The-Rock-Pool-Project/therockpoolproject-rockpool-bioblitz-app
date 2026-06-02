import { Component, Input, OnInit, inject } from '@angular/core';
import { Taxonomy } from 'src/app/models/inat';
import { CreatureStats } from 'src/app/models/stats.model';
import { UkScoreService } from 'src/app/services/uk-score/uk-score.service';
import { RarityDatasetService } from 'src/app/services/rarity-dataset/rarity-dataset.service';

@Component({
    selector: 'app-creature-card',
    templateUrl: './creature-card.component.html',
    styleUrls: ['./creature-card.component.scss'],
    standalone: false
})
export class CreatureCardComponent implements OnInit {
  private ukScoreService = inject(UkScoreService);
  private rarityDataset = inject(RarityDatasetService);

  @Input() public creature: any | null = null;
  public type: string = 'taxonomy';

  ngOnInit() {
    if (this.creature?.commonName) {
      this.type = 'stats';
    }
  }

  /**
   * Returns the UK observation count for this creature (from the service).
   */
  get ukCount(): number {
    return this.creature ? this.ukScoreService.getUkCount(this.creature.id) ?? 0 : 0;

  }

  /**
   * Rarity points for this creature, on the 1-100 scale from
   * `rarity_scores.json`. Falls back to 200 for taxa outside the dataset,
   * mirroring the cloud-function aggregation.
   */
  get ukScore(): number {
    if (!this.creature) return 0;

    if (this.type === 'stats') {
      return this.creature.score ?? 0;
    }

    return this.rarityDataset.pointsForTaxon(this.creature.id);
  }
  get inatUrl(): string | null {
    const taxonId = this.type === 'stats' ? this.creature?.taxonId : this.creature?.id;
    return taxonId ? `https://www.inaturalist.org/taxa/${taxonId}` : null;
  }
}
