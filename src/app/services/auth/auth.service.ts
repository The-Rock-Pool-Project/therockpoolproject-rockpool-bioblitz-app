
import { Injectable, NgZone, inject } from '@angular/core';
import { Auth, authState, signInWithEmailAndPassword, sendPasswordResetEmail, signInWithCustomToken, UserCredential, User} from '@angular/fire/auth';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { Firestore, doc, getDoc } from '@angular/fire/firestore';
import { BehaviorSubject, Observable } from 'rxjs';

@Injectable({
  providedIn: 'root'
})
export class AuthService {
    private ngZone = inject(NgZone);


    public loggedIn: BehaviorSubject<boolean> = new BehaviorSubject<boolean>(false);
    // private authStateSubscription: Subscription;
    private afAuth: Auth = inject(Auth);
    private authState$ = authState(this.afAuth);
    private functions = inject(Functions);
    private firestore: Firestore = inject(Firestore);

    /**
     * Cached result of the admins/{uid} lookup, per signed-in session.
     * null = not looked up yet. Cleared on sign-out so a second account in
     * the same tab never inherits the first one's answer.
     */
    private adminCache: { uid: string; isAdmin: boolean } | null = null;

    public init(): void {
        this.afAuth.onAuthStateChanged((user) => {
          this.ngZone.run(() => {
            if (user) {
              console.log('loggedIn', user);
              this.loggedIn.next(true);
            } else {
              this.adminCache = null;
              this.loggedIn.next(false);
              console.log('loggedOut');
            }
          });
        });
        const authStateSubscription = this.authState$.subscribe((aUser: User | null) => {
            //handle auth state changes here. Note, that user will be null if there is no currently logged in user.
         // console.log(aUser);
        })
      }

    public login(email: string, password: string): Promise<UserCredential> {
        return signInWithEmailAndPassword(this.afAuth, email, password);
    }

    public logout(): Promise<void> {
        return this.afAuth.signOut();
    }

    public forgotPassword(email: string): Promise<void> {
        return sendPasswordResetEmail(this.afAuth, email);
    }

    public async getUserEmail(): Promise<string> {
        return (await this.afAuth.currentUser)?.email as string;
    }

    /**
     * Whether the signed-in user is an admin.
     *
     * Backed by an `admins/{uid}` doc (uid is the iNat login). Deliberately
     * NOT a field on userData: that doc is client-writable and is replaced
     * wholesale by setDoc on every sign-in, so a flag there would be both
     * self-grantable and wiped at login.
     *
     * This only decides whether admin UI is rendered. Every admin action is
     * re-checked server-side in the callable, so a tampered answer here
     * grants nothing.
     *
     * Cached per session — callers render it from templates, so it must not
     * hit Firestore on every change-detection pass.
     */
    public async isAdmin(): Promise<boolean> {
        const uid = this.getCurrentUserUid();
        if (!uid) return false;
        if (this.adminCache?.uid === uid) return this.adminCache.isAdmin;

        try {
            const snap = await getDoc(doc(this.firestore, `admins/${uid}`));
            this.adminCache = { uid, isAdmin: snap.exists() };
            // Logged either way: an admin who cannot see their controls has no
            // other signal, and "denied" vs "no such doc" are very different
            // problems (rules not deployed vs wrong doc id / wrong project).
            console.info(
                `[auth] admin check for "${uid}": ${snap.exists() ? 'is admin' : 'no admins/ doc'}`,
            );
            return this.adminCache.isAdmin;
        } catch (err) {
            // Deliberately not cached — a transient failure should not pin the
            // user as non-admin for the rest of the session.
            console.warn(`[auth] admin check for "${uid}" FAILED (read denied?)`, err);
            return false;
        }
    }

    public getCurrentUser(): User | null {
        return this.afAuth.currentUser;
    }

    public getCurrentUserUid(): string {
        const user = this.afAuth.currentUser;
        return user?.uid as string;
    }

    public get authState(): Observable<User | null> {
        return this.authState$;
    }

  public async getFirebaseToken(inatAccessToken: string) {
    const createToken = httpsCallable(this.functions, 'createCustomToken');
    const tokenResp = await createToken({
      inatAccessToken,
    });
    return tokenResp.data as string;
  }

  public signInWithCustomToken(token: string): Promise<UserCredential> {
    return signInWithCustomToken(this.afAuth, token);
  }

  public async deleteAccount(): Promise<void> {
    const fn = httpsCallable(this.functions, 'deleteAccount');
    await fn({});

    const user = await this.afAuth.currentUser;
    if (!user) return;

    try {
      await user.delete();
    } catch (e: any) {
      if (e.code === 'auth/user-token-expired') {
        console.warn('Account deleted on server; local token expired.');
      } else {
        throw e;
      }
    }
  }
}
