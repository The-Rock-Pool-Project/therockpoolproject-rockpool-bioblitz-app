import { Component, inject } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { validationMessages } from 'src/app/models/validationMessages';
import { AuthService } from 'src/app/services/auth/auth.service';
import { LoadingController } from '@ionic/angular';
@Component({
    selector: 'app-login',
    templateUrl: './login.page.html',
    styleUrls: ['./login.page.scss'],
    standalone: false
})
export class LoginPage {
  private authService = inject(AuthService);
  private router = inject(Router);
  private loadingCtrl = inject(LoadingController);


  public loginForm: FormGroup;
  public validationMessages;
  public loginError: string | null = null;

  constructor() {
    this.loginForm = new FormGroup({
      email: new FormControl('', [Validators.email, Validators.required]),
      password: new FormControl('', [Validators.required])
    });
    this.validationMessages = validationMessages;
  }

  public async onSubmit(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const loader = await this.loadingCtrl.create({
      message: 'Logging in...'
    })
    loader.present();
    this.authService.login(this.loginForm.controls['email'].value, this.loginForm.controls['password'].value).then(() => {
      loader.dismiss();
      this.router.navigate(['/dashboard']);
    }).catch((err) => {
      loader.dismiss();
      this.loginError = 'There was an issue logging you in with those details.  Please try again. ' + err.message;
    })
  }
}
