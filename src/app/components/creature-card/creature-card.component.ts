import { Component, Input, OnInit, inject } from '@angular/core';
import { Taxonomy } from 'src/app/models/inat';
import { CreatureStats } from 'src/app/models/stats.model';
import { calculateScore } from 'src/app/utils/scoring.utils';
import { UkScoreService } from 'src/app/services/uk-score/uk-score.service';

@Component({
    selector: 'app-creature-card',
    templateUrl: './creature-card.component.html',
    styleUrls: ['./creature-card.component.scss'],
    standalone: false
})
export class CreatureCardComponent implements OnInit {
  private ukScoreService = inject(UkScoreService);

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
   * Returns the UK-based score for this creature.
   */
  get ukScore(): number {
    if (!this.creature) return 0;

    if (this.type === 'stats') {
      return this.creature.score ?? 0;
    }

    const taxonId = this.creature.id;
    return calculateScore(this.ukScoreService.getUkCount(taxonId) ?? 0);
  }
  get inatUrl(): string | null {
    const taxonId = this.type === 'stats' ? this.creature?.taxonId : this.creature?.id;
    return taxonId ? `https://www.inaturalist.org/taxa/${taxonId}` : null;
  }


  protected readonly calculateScore = calculateScore;
}
