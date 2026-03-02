import { HttpClient, HttpHeaders } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { Browser } from '@capacitor/browser';
import { first, lastValueFrom, Observable, tap } from 'rxjs';
import { AuthResponse } from 'src/app/models/auth';
import { INatUser, RP_TIMEZONE, UserKeys } from 'src/app/models/user';
import { environment } from 'src/environments/environment';

@Injectable({
  providedIn: 'root'
})
export class InatAuthService {

  private _userId: number | null = null;
  private functions = inject(Functions);

  constructor(
    private httpClient: HttpClient,

  ) { }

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
    Browser.open({
      url: environment.inat.auth_url + '/oauth/authorize?client_id=' 
      + environment.inat.app_id + '&redirect_uri=' + environment.inat.redirect_uri
      + '&response_type=code',
      windowName: '_self'
    })
  }
}
