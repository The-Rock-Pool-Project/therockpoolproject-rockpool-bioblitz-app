import { Injectable } from '@angular/core';
import { Member } from '../models/member';
import { MOCK_MEMBER } from './mock-data';

/**
 * Stands in for MemberService under `environment.isFake` (`npm start`).
 *
 * Exists so the hubs page can pin the signed-in user's own hub without
 * reaching for Firestore in dev. `MOCK_MEMBER.hub` is a mid-alphabet hub on
 * purpose: pinned to the top it is obviously out of A-Z order, so the
 * behaviour is visible rather than a coincidence.
 */
@Injectable()
export class MockMemberService {
  async getMemberRecord(_uid: string): Promise<Member | null> {
    return { ...MOCK_MEMBER };
  }

  async hasMemberRecord(_uid: string): Promise<boolean> {
    return true;
  }

  async createMemberRecord(): Promise<void> {
    // Nothing to create; the fixture is static.
  }
}
