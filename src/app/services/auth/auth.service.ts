
import { Injectable, NgZone, inject } from '@angular/core';
import { Auth, authState, signInWithEmailAndPassword, sendPasswordResetEmail, signInWithCustomToken, UserCredential, User} from '@angular/fire/auth';
import { Functions, httpsCallable } from '@angular/fire/functions';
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

    public init(): void {
        this.afAuth.onAuthStateChanged((user) => {
          this.ngZone.run(() => {
            if (user) {
              console.log('loggedIn', user);
              this.loggedIn.next(true);
            } else {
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
