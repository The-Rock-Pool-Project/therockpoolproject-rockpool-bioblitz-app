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
  public hasError: boolean = false;

  constructor() { 
    const params = this.activatedRoute.snapshot.queryParams;
    if (params && params['code']) {
      this.code = params['code'];
    }
  }

  ngOnInit() {
   this.fetchToken();
  }

  public async fetchToken() {
    try {
      const token = await this.inatAuthService.getAuthToken(this.code);
      this.userService.setAuthToken(token);
      const data = await this.inatAuthService.getiNatDetails(token);
      const fbToken = await this.authService.getFirebaseToken(data.login);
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
