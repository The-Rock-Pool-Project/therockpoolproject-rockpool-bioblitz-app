import { Injectable, inject } from '@angular/core';
import { Auth } from '@angular/fire/auth';
import { Firestore, Timestamp, addDoc, arrayUnion, collection, doc, getDoc, setDoc, updateDoc } from '@angular/fire/firestore';
import {  UserConnections, UserData, UserKeys } from 'src/app/models/user';
import { AuthService } from '../auth/auth.service';

@Injectable({
  providedIn: 'root'
})
export class UserService {
  private authService = inject(AuthService);



  private userKeys: UserKeys = {
    authToken: '',
    apiToken: ''
  }
  private _userId: string = '';
  private _userData: UserData | null = null;
  private firestore: Firestore = inject(Firestore);

  constructor() {
    this.authService.loggedIn.subscribe((status) => {
      if (status) {
        this._userId = this.authService.getCurrentUserUid();
        this.getDetails(this._userId);
      }
    })
  }

  public setAuthToken(token: string) {
    this.userKeys.authToken = token;
  }

  public setTokens(token: string, userId: string, email: string, inatId: number) {
    this.userKeys.apiToken = token;
    const data: Partial<UserData> = {
      api_token: token,
      auth_token: this.userKeys.authToken,
      token_timestamp: Timestamp.now(),
      inat_user_id: inatId,
      email: email
    }
    return setDoc(doc(this.firestore, 'userData', userId), data);
  }

  public setApiToken(token: string, userId: string) {
    this.userKeys.apiToken = token;
    const data: Partial<UserData> = {
      api_token: token,
      token_timestamp: Timestamp.now()
    }
    return updateDoc(doc(this.firestore, 'userData', userId), data);
  }

  public get userId() {
    return this._userId;
  }


  public setDetails(data: Partial<UserData>, userId: string): Promise<void> {
    return updateDoc(doc(this.firestore, 'userData', userId), data);
  }

  public getDetails(userId: string): Promise<UserData | undefined> {
    return getDoc(doc(this.firestore, 'userData', userId)).then((data) => {
      if (data.data()) {
        this._userData = data.data() as UserData;
        return data.data() as UserData;
      } else {
        return;
      }
    });
  }

  public get userData() {
    return this._userData;
  }

  public async addToTeam(code: string, event: string, userId: string) {
    const userRef = doc(this.firestore, `users/${userId}`);
    const userSnap = await getDoc(userRef);
    const userData = userSnap.exists() ? userSnap.data() as UserConnections : {};

    const updatedTeams = {
      ...(userData?.['teams'] || {}),
      [event]: code
    };

    try {
      await setDoc(userRef, { teams: updatedTeams }, { merge: true });
    } catch (err) {
      console.error('[addToTeam] users/{uid} write failed', { userId, event, code, err });
      throw err;
    }

    // firestore.rules disallow update on userStats. Only write if the doc
    // doesn't exist; a stale doc (e.g. from a prior team join that wasn't
    // cleaned up) would otherwise trigger a permissions error and hang the
    // join flow.
    const statsRef = doc(this.firestore, 'userStats', `${event}_${userId}`);
    const statsSnap = await getDoc(statsRef);
    if (!statsSnap.exists()) {
      try {
        await setDoc(statsRef, {
          userId,
          eventId: event,
          observationCount: 0,
          potentialScore: 0,
          actualScore: 0,
          createdAt: new Date()
        });
      } catch (err) {
        console.error('[addToTeam] userStats create failed', { userId, event, err });
        throw err;
      }
    } else {
      console.warn('[addToTeam] userStats already exists; skipping create', { userId, event });
    }

    return;
  }




}
