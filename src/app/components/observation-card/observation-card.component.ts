import { Component, Input, inject } from '@angular/core';
import { FirebaseObservation } from 'src/app/models/firebase-observation.model';
import { calculateScore } from 'src/app/utils/scoring.utils';
import { UkScoreService } from 'src/app/services/uk-score/uk-score.service';

@Component({
    selector: 'app-observation-card',
    templateUrl: './observation-card.component.html',
    styleUrls: ['./observation-card.component.scss'],
    standalone: false
})
export class ObservationCardComponent {
  private ukScoreService = inject(UkScoreService);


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

  protected readonly calculateScore = calculateScore;
}
