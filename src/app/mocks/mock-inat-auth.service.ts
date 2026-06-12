import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';

@Injectable()
export class MockInatAuthService {
  private router = inject(Router);

  private _userId: number | null = 99001;

  public get userId(): number | null {
    return this._userId;
  }

  public getAPIToken(_access_token: string): Promise<string> {
    return Promise.resolve('mock-api-token');
  }

  public getiNatDetails(_token: string): Promise<any> {
    return Promise.resolve({
      login: 'mock-user',
      email: 'rockpooler@example.com',
      id: 99001,
      observations_count: 12,
      medium_user_icon_url: 'https://i.pravatar.cc/150?u=mock-user',
    });
  }

  public async getAuthToken(_code: string): Promise<string> {
    return 'mock-access-token';
  }

  public requestAccess(): void {
    this.router.navigate(['/event-list']);
  }

  public consumeOAuthState(): string | null {
    return 'mock-state';
  }
}
