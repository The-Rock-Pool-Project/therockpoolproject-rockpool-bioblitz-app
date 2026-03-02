import { Injectable } from '@angular/core';
import ukScores from 'src/assets/data/uk_score.json';

@Injectable({
  providedIn: 'root'
})
export class UkScoreService {
  private scoreMap: Map<number, number>;

  constructor() {
    this.scoreMap = new Map(ukScores.map(item => [item.id, item.ukCount]));
  }

  getUkCount(taxonId: number): number | undefined {
    return this.scoreMap.get(taxonId);
  }
}
