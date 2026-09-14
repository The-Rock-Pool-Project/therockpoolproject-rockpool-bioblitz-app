import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable, of } from 'rxjs';
import { MOCK_USER_UID } from './mock-data';

@Injectable()
export class MockAuthService {
  /**
   * True in dev so admin-only panels render locally. Admin actions are still
   * checked server-side.
   */
  public async isAdmin(): Promise<boolean> {
    return true;
  }

  public loggedIn = new BehaviorSubject<boolean>(true);

  public init(): void {}

  public login(_email: string, _password: string): Promise<any> {
    return Promise.resolve({ user: { uid: MOCK_USER_UID } });
  }

  public logout(): Promise<void> {
    return Promise.resolve();
  }

  public forgotPassword(_email: string): Promise<void> {
    return Promise.resolve();
  }

  public async getUserEmail(): Promise<string> {
    return 'rockpooler@example.com';
  }

  public getCurrentUser(): any {
    return { uid: MOCK_USER_UID, email: 'rockpooler@example.com' };
  }

  public getCurrentUserUid(): string {
    return MOCK_USER_UID;
  }

  public get authState(): Observable<any> {
    return of({ uid: MOCK_USER_UID, email: 'rockpooler@example.com' });
  }

  public async getFirebaseToken(_inatAccessToken: string): Promise<string> {
    return 'mock-custom-token';
  }

  public signInWithCustomToken(_token: string): Promise<any> {
    return Promise.resolve({ user: { uid: MOCK_USER_UID } });
  }

  public async deleteAccount(): Promise<void> {}
}
