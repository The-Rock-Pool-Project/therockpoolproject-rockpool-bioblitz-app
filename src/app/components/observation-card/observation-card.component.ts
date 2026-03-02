import { Component, Input, OnInit } from '@angular/core';
import { Browser } from '@capacitor/browser';
import { FirebaseObservation } from 'src/app/models/firebase-observation.model';
import { calculateScore } from 'src/app/utils/scoring.utils';
import { UkScoreService } from 'src/app/services/uk-score/uk-score.service';

@Component({
  selector: 'app-observation-card',
  templateUrl: './observation-card.component.html',
  styleUrls: ['./observation-card.component.scss'],
})
export class ObservationCardComponent implements OnInit {

  @Input() public isGuide: boolean = false;
  @Input() public observation: FirebaseObservation | null = null;
  @Input() public verify: boolean = false;

  constructor(private ukScoreService: UkScoreService) { }

  ngOnInit() {
  }

  public openInat() {
    if (!this.observation?.inatUrl) return;
    Browser.open({
      url: this.observation?.inatUrl,
    })
  }

  get ukCount(): number {
    return this.observation ? this.ukScoreService.getUkCount(this.observation.taxonId) ?? 0 : 0;
  }

  protected readonly calculateScore = calculateScore;
}
