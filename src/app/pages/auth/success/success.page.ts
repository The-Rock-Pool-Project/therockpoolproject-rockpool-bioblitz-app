import { Component, OnInit, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from 'src/app/services/auth/auth.service';
import { InatAuthService } from 'src/app/services/inat-auth/inat-auth.service';
import { UserService } from 'src/app/services/user/user.service';

@Component({
    selector: 'app-success',
    templateUrl: './success.page.html',
    styleUrls: ['./success.page.scss'],
    standalone: false
})
export class SuccessPage implements OnInit {
  private activatedRoute = inject(ActivatedRoute);
  private userService = inject(UserService);
  private inatAuthService = inject(InatAuthService);
  private authService = inject(AuthService);
  private router = inject(Router);

  private static readonly RESTART_FLAG_KEY = 'inat_oauth_restart_attempted';

  private code: string = '';
  private returnedState: string = '';
  public hasError: boolean = false;

  constructor() {
    const params = this.activatedRoute.snapshot.queryParams;
    if (params && params['code']) {
      this.code = params['code'];
    }
    if (params && params['state']) {
      this.returnedState = params['state'];
    }
  }

  ngOnInit() {
   this.fetchToken();
  }

  public async fetchToken() {
    try {
      // OAuth CSRF defence: the `state` value we set before redirecting
      // must round-trip back unchanged. A missing or mismatched state means
      // the callback URL was crafted by a third party (or this tab never
      // started the OAuth flow) — refuse to exchange the code in that case.
      const expectedState = this.inatAuthService.consumeOAuthState();

      // Self-heal: when state is missing in BOTH the URL and localStorage,
      // an unusual edge case lost the nonce. Silently restart through
      // requestAccess() — same effect as the user tapping Try again, no
      // error shown. Belt-and-braces: only restart once per stuck state so
      // we can't loop indefinitely if something keeps clobbering storage.
      if (!this.returnedState && !expectedState) {
        const alreadyRestarted = localStorage.getItem(SuccessPage.RESTART_FLAG_KEY);
        if (alreadyRestarted) {
          localStorage.removeItem(SuccessPage.RESTART_FLAG_KEY);
          throw new Error('OAuth state missing after self-heal restart');
        }
        localStorage.setItem(SuccessPage.RESTART_FLAG_KEY, '1');
        this.inatAuthService.requestAccess();
        return;
      }
      // Successful round-trip — clear the one-shot flag so future
      // legitimate sign-ins can self-heal again if they ever need to.
      localStorage.removeItem(SuccessPage.RESTART_FLAG_KEY);

      if (!expectedState || expectedState !== this.returnedState) {
        throw new Error('OAuth state mismatch');
      }
      const token = await this.inatAuthService.getAuthToken(this.code);
      this.userService.setAuthToken(token);
      const data = await this.inatAuthService.getiNatDetails(token);
      const fbToken = await this.authService.getFirebaseToken(token);
      await this.authService.signInWithCustomToken(fbToken);
      const apiToken = await this.inatAuthService.getAPIToken(token);
      const userId = this.authService.getCurrentUserUid();
      await this.userService.setTokens(apiToken, userId, data.email, data.id);
      this.router.navigate(['/event-list']);
    } catch(err) {
      this.hasError = true;
      console.log(err);
      alert('There was an error connecting the account');
    }
  }

  public async authenticateInat() {
    this.inatAuthService.requestAccess();
  }

}
