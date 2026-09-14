import { Component, OnInit, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import * as Sentry from '@sentry/angular';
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
      // OAuth CSRF check. The `state` set before redirecting must come back
      // unchanged. If it is missing or different, the callback was forged or
      // this tab never started the flow, so don't exchange the code.
      const expectedState = this.inatAuthService.consumeOAuthState();
      const restartFlag = localStorage.getItem(SuccessPage.RESTART_FLAG_KEY);

      Sentry.addBreadcrumb({
        category: 'oauth',
        message: 'fetchToken entry',
        level: 'info',
        data: {
          returnedStateLen: this.returnedState.length,
          expectedStatePresent: !!expectedState,
          restartFlagSet: !!restartFlag,
        },
      });

      // If localStorage lost the nonce, restart the flow instead of erroring.
      // CSRF still holds because a stored nonce must match the URL (checked
      // below), and with none stored a forged callback can only start a new
      // OAuth flow. The restart flag allows one restart per stuck state.
      if (!expectedState) {
        if (restartFlag) {
          localStorage.removeItem(SuccessPage.RESTART_FLAG_KEY);
          Sentry.addBreadcrumb({
            category: 'oauth',
            message: 'fetchToken: restart flag still set, surfacing error',
            level: 'warning',
          });
          throw new Error('OAuth state missing after self-heal restart');
        }
        localStorage.setItem(SuccessPage.RESTART_FLAG_KEY, '1');
        Sentry.addBreadcrumb({
          category: 'oauth',
          message: 'fetchToken: state missing, silent restart',
          level: 'info',
        });
        this.inatAuthService.requestAccess();
        return;
      }
      // Nonce found, so reset the flag to allow a future restart.
      localStorage.removeItem(SuccessPage.RESTART_FLAG_KEY);

      if (expectedState !== this.returnedState) {
        Sentry.addBreadcrumb({
          category: 'oauth',
          message: 'fetchToken: strict state mismatch',
          level: 'error',
        });
        throw new Error('OAuth state mismatch');
      }
      const token = await this.inatAuthService.getAuthToken(this.code);
      this.userService.setAuthToken(token);
      const data = await this.inatAuthService.getiNatDetails(token);
      const fbToken = await this.authService.getFirebaseToken(token);
      await this.authService.signInWithCustomToken(fbToken);
      const apiToken = await this.inatAuthService.getAPIToken(token);
      const userId = this.authService.getCurrentUserUid();
      await this.userService.setTokens(apiToken, userId, data.email, data.id, data.login);
      this.router.navigate(['/home']);
    } catch(err) {
      this.hasError = true;
      console.log(err);
      alert('Could not connect your account');
    }
  }

  public async authenticateInat() {
    this.inatAuthService.requestAccess();
  }

}
