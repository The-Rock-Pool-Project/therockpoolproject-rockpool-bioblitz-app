import { TestBed } from '@angular/core/testing';

import { InatDataService } from './inat-data.service';

describe('InatDataService', () => {
  let service: InatDataService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(InatDataService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
