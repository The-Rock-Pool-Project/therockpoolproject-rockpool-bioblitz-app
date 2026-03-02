import { TestBed } from '@angular/core/testing';

import { UkScoreService } from './uk-score.service';

describe('UkScoreService', () => {
  let service: UkScoreService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(UkScoreService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
