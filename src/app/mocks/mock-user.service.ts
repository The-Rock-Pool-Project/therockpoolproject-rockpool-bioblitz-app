import { Injectable } from '@angular/core';
import { MOCK_USER_UID, MOCK_USER_DATA } from './mock-data';

@Injectable()
export class MockUserService {
  private _userId = MOCK_USER_UID;
  private _userData: any = { ...MOCK_USER_DATA };

  public get userId(): string {
    return this._userId;
  }

  public get userData(): any {
    return this._userData;
  }

  public setAuthToken(_token: string): void {}

  public setTokens(_token: string, _userId: string, _email: string, _inatId: number): Promise<void> {
    return Promise.resolve();
  }

  public setApiToken(_token: string, _userId: string): Promise<void> {
    return Promise.resolve();
  }

  public setDetails(_data: any, _userId: string): Promise<void> {
    return Promise.resolve();
  }

  public getDetails(_userId: string): Promise<any> {
    return Promise.resolve({ ...MOCK_USER_DATA });
  }

  public async addToTeam(_code: string, _event: string, _userId: string): Promise<void> {}
}
