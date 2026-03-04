import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { MOCK_TEAM, MOCK_TEAM_CODE, MOCK_EVENT_SLUG } from './mock-data';

@Injectable()
export class MockTeamService {
  public currentTeam = new BehaviorSubject<any>({ ...MOCK_TEAM });

  public async addTeam(_name: string, _code: string, _event: string, _creator: string, _inatId: number): Promise<any> {
    return {} as any;
  }

  public async teamExists(_code: string, _event: string): Promise<any> {
    if (_code === MOCK_TEAM_CODE) return { exists: () => true, data: () => MOCK_TEAM };
    return undefined;
  }

  public async addUserToTeam(_uid: string, _inatId: number, _code: string): Promise<void> {}

  public async loadUserTeam(_uid: string, _eventId: string): Promise<BehaviorSubject<any>> {
    if (_eventId === MOCK_EVENT_SLUG) {
      this.currentTeam.next({ ...MOCK_TEAM });
    } else {
      this.currentTeam.next(null);
    }
    return this.currentTeam;
  }

  public async getTeams(_eventId: string): Promise<any[]> {
    return [{ ...MOCK_TEAM, id: MOCK_TEAM_CODE }];
  }

  public async userAlreadyInTeam(_uid: string, _eventId: string): Promise<boolean> {
    return true;
  }

  public async removeUserFromTeam(_uid: string, _code: string, _eventId: string): Promise<void> {
    this.currentTeam.next(undefined);
  }
}
