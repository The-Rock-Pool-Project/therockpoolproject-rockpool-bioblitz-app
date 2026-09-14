import { HttpClient, HttpHeaders } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { first, lastValueFrom, Observable, tap } from 'rxjs';
import * as Sentry from '@sentry/angular';
import { AuthResponse } from 'src/app/models/auth';
import { INatUser, RP_TIMEZONE, UserKeys } from 'src/app/models/user';
import { environment } from 'src/environments/environment';

@Injectable({
  providedIn: 'root'
})
export class InatAuthService {
  private httpClient = inject(HttpClient);


  private _userId: number | null = null;
  private functions = inject(Functions);

  public get userId(): number | null {
    return this._userId;
  }

  public getAPIToken(access_token: string): Promise<any> {
    const headers = new HttpHeaders({
        'Authorization': `Bearer ${access_token}`
    })
    return lastValueFrom(this.httpClient.get('https://www.inaturalist.org/users/api_token', {
        headers: headers
    })).then((data: any) => {
      return data.api_token;
    });
  }

  /*public registerAccount() {
    return lastValueFrom(this.httpClient.post('https://www.inaturalist.org/users.json', {
      user: this._newUser
    }))
    .catch((err) => {
      console.log(err);
    });
  }*/

  public getiNatDetails(token: string): Promise<INatUser> {
    const headers = new HttpHeaders({
        'Authorization': `Bearer ${token}`
    })
    return lastValueFrom(this.httpClient.get<INatUser>('https://www.inaturalist.org/users/edit.json', {
        headers: headers
    })).then((data) => {
      const userId = data.id;
      this._userId = userId;
      return data;
    })
  }

  public async getAuthToken(code: string) {
    const makeCall = httpsCallable(this.functions, 'getINatToken');
    const response = await makeCall({
      code: code
    })
    const token = (response.data as AuthResponse).access_token;
    return token;
  }

  public requestAccess() {
    const state = this.createOAuthState();
    // localStorage because on Android the installed PWA gets the OAuth
    // callback in a new tab, where sessionStorage would be empty.
    // `consumeOAuthState` deletes it so the nonce stays single-use.
    localStorage.setItem(InatAuthService.OAUTH_STATE_KEY, state);

    // Read back to catch a silently dropped write (quota, private mode).
    const readBack = localStorage.getItem(InatAuthService.OAUTH_STATE_KEY);
    Sentry.addBreadcrumb({
      category: 'oauth',
      message: 'requestAccess writing state',
      level: 'info',
      data: {
        stateLen: state.length,
        readBackMatches: readBack === state,
        localStorageKeys: this.safeLocalStorageLength(),
      },
    });

    const url = environment.inat.auth_url + '/oauth/authorize?client_id='
      + encodeURIComponent(environment.inat.app_id)
      + '&redirect_uri=' + encodeURIComponent(environment.inat.redirect_uri)
      + '&response_type=code'
      + '&state=' + encodeURIComponent(state);
    window.location.href = url;
  }

  private safeLocalStorageLength(): number {
    try {
      return localStorage.length;
    } catch {
      return -1;
    }
  }

  /**
   * Read and clear the OAuth state nonce set by `requestAccess`, or null if
   * none. The success page checks it against the callback's `state` param to
   * block CSRF with a forged callback URL.
   */
  public consumeOAuthState(): string | null {
    const state = localStorage.getItem(InatAuthService.OAUTH_STATE_KEY);
    localStorage.removeItem(InatAuthService.OAUTH_STATE_KEY);
    return state;
  }

  private static readonly OAUTH_STATE_KEY = 'inat_oauth_state';

  private createOAuthState(): string {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
}
