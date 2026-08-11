import { Injectable, inject } from '@angular/core';
import { Auth } from '@angular/fire/auth';
import { Firestore, Timestamp, addDoc, arrayUnion, collection, doc, getDoc, setDoc, updateDoc } from '@angular/fire/firestore';
import * as Sentry from '@sentry/angular';
import {  UserConnections, UserData, UserKeys } from 'src/app/models/user';
import { AuthService } from '../auth/auth.service';
import { InatAuthService } from '../inat-auth/inat-auth.service';

@Injectable({
  providedIn: 'root'
})
export class UserService {
  private authService = inject(AuthService);
  private inatAuthService = inject(InatAuthService);



  private userKeys: UserKeys = {
    authToken: '',
    apiToken: ''
  }
  private _userId: string = '';
  private _userData: UserData | null = null;
  private _loginLookup: Promise<string | null> | null = null;
  private firestore: Firestore = inject(Firestore);

  constructor() {
    this.authService.loggedIn.subscribe((status) => {
      if (!status) {
        // Multi-account switch bug: without clearing, the next signed-in
        // user reads the previous user's cached data (email / inat id /
        // tokens) until the async getDetails below resolves. Downstream
        // writes then carry the wrong inat_user_id and trip Firestore
        // rule checks such as `inatUsers[0] == userDataDoc().inat_user_id`
        // during team create.
        this._userData = null;
        this._userId = '';
        this._loginLookup = null;
        this.userKeys = { authToken: '', apiToken: '' };
        return;
      }
      this._userId = this.authService.getCurrentUserUid();
      if (!this._userId) return;
      // Fire-and-forget the cache warm. Swallow rejections so a
      // transient permission-denied (token mid-refresh, deleted account,
      // etc.) doesn't bubble out as an unhandled rejection and trip the
      // global Sentry error handler. We still emit a Sentry breadcrumb
      // so the diagnostic signal is preserved on any captured event.
      this.getDetails(this._userId).catch((err) => {
        const code = (err as { code?: string })?.code ?? 'unknown';
        Sentry.addBreadcrumb({
          category: 'user-service',
          message: 'background getDetails failed',
          level: 'warning',
          data: { uid: this._userId, code },
        });
        console.warn('[UserService] background getDetails failed', err);
      });
    });
  }

  public setAuthToken(token: string) {
    this.userKeys.authToken = token;
  }

  public setTokens(token: string, userId: string, email: string, inatId: number, login?: string) {
    this.userKeys.apiToken = token;
    const data: Partial<UserData> = {
      api_token: token,
      auth_token: this.userKeys.authToken,
      token_timestamp: Timestamp.now(),
      inat_user_id: inatId,
      email: email
    }
    // Only write `login` when we actually have one — an undefined value is
    // rejected by Firestore, and the field is optional by design.
    if (login) data.login = login;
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

  /**
   * The signed-in user's iNat login handle, or null if not yet resolved.
   * Synchronous so templates can gate on it without awaiting — observation
   * cards use it to decide whether a record is the viewer's own, and a list
   * of cards must not fire a request per row.
   */
  public get inatLogin(): string | null {
    return this._userData?.login ?? null;
  }

  /**
   * Whether a record was made by the signed-in user.
   *
   * Observations key their recorder by iNat login, so this compares against
   * the cached `login`. Case-insensitive: iNat treats logins that way, and a
   * mismatch here would wrongly attribute someone's record.
   *
   * False until the login has resolved, so callers show the neutral state
   * rather than briefly claiming someone else's record as yours.
   */
  public isOwnObservation(recorderLogin: string | null | undefined): boolean {
    const login = this.inatLogin;
    if (!login || !recorderLogin) return false;
    return recorderLogin.toLowerCase() === login.toLowerCase();
  }

  /**
   * Resolve the iNat login for user docs created before it was stored, then
   * persist it so the lookup happens at most once per user. New sign-ins get
   * the login from `setTokens` and never reach the network here.
   *
   * Concurrent callers share one in-flight request — several observation
   * lists rendering at once must not each hit iNaturalist.
   */
  public ensureInatLogin(): Promise<string | null> {
    if (this._userData?.login) return Promise.resolve(this._userData.login);
    if (this._loginLookup) return this._loginLookup;

    const uid = this._userId;
    const token = this._userData?.auth_token;
    if (!uid || !token) return Promise.resolve(null);

    this._loginLookup = this.inatAuthService.getiNatDetails(token)
      .then(async (details) => {
        const login = details?.login ?? null;
        if (!login) return null;
        if (this._userData) this._userData.login = login;
        // Best-effort persist. A failure here only costs one extra lookup
        // next session, so it must not break sharing for this one.
        await this.setDetails({ login }, uid).catch((err) => {
          console.warn('[UserService] could not persist iNat login', err);
        });
        return login;
      })
      .catch((err) => {
        Sentry.addBreadcrumb({
          category: 'user-service',
          message: 'iNat login lookup failed',
          level: 'warning',
        });
        console.warn('[UserService] iNat login lookup failed', err);
        return null;
      })
      .finally(() => {
        this._loginLookup = null;
      });

    return this._loginLookup;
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
