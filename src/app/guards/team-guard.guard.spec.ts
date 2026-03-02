import { TestBed } from '@angular/core/testing';
import { CanActivateFn } from '@angular/router';

import { teamGuardGuard } from './team-guard.guard';

describe('teamGuardGuard', () => {
  const executeGuard: CanActivateFn = (...guardParameters) => 
      TestBed.runInInjectionContext(() => teamGuardGuard(...guardParameters));

  beforeEach(() => {
    TestBed.configureTestingModule({});
  });

  it('should be created', () => {
    expect(executeGuard).toBeTruthy();
  });
});
