import { Injectable } from '@angular/core';
import { Observable, of } from 'rxjs';
import {
  MOCK_TEAM_STATS,
  MOCK_USER_STATS,
  MOCK_CREATURE_STATS,
  MOCK_USER_UID,
} from './mock-data';
import { TeamStats, UserStats, CreatureStats } from '../models/stats.model';

@Injectable()
export class MockStatsService {
  getTeamStats(_eventId: string): Observable<TeamStats[]> {
    return of(MOCK_TEAM_STATS);
  }

  getUserStats(_eventId: string): Observable<UserStats[]> {
    return of(MOCK_USER_STATS);
  }

  getStatsForUserIds(userIds: string[], _eventId: string): Observable<UserStats[]> {
    return of(MOCK_USER_STATS.filter(s => userIds.includes(s.userId)));
  }

  async getCreatureStats(_eventId: string): Promise<CreatureStats[]> {
    return [...MOCK_CREATURE_STATS];
  }

  async getCurrentUserId(): Promise<string> {
    return MOCK_USER_UID;
  }

  async getUserData(_userId: string): Promise<any> {
    return { teams: { 'mock-bioblitz-lyme-regis': 'tide-turners-abc' } };
  }

  async getTotalVerifiedScore(_userId: string): Promise<number> {
    return 1840;
  }

  async getBestScoreForUser(_userId: string): Promise<number | null> {
    return 7;
  }
}
