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
      // OAuth CSRF defence: the `state` value we set before redirecting must
      // round-trip back unchanged. A missing or mismatched state means the
      // callback URL was crafted by a third party (or this tab never started
      // the OAuth flow) — refuse to exchange the code in either case.
      const expectedState = this.inatAuthService.consumeOAuthState();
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
