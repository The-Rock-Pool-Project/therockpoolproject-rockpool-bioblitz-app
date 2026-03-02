import { TestBed } from '@angular/core/testing';

import { InatAuthService } from './inat-auth.service';

describe('InatAuthService', () => {
  let service: InatAuthService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(InatAuthService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
