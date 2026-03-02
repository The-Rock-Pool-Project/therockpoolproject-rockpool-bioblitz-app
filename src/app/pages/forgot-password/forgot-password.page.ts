import { Component, OnInit } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { AuthService } from 'src/app/services/auth/auth.service';
import { Router } from '@angular/router';
import { LoadingController } from '@ionic/angular';
import { validationMessages } from 'src/app/models/validationMessages';
@Component({
  selector: 'app-forgot-password',
  templateUrl: './forgot-password.page.html',
  styleUrls: ['./forgot-password.page.scss']
})
export class ForgotPasswordPage implements OnInit {

  public forgotForm: FormGroup;
  public validationMessages;
  public sendError: string | null = null;
  public sendComplete: boolean = false;

  constructor(
    private authService: AuthService,
    private loadingCtrl: LoadingController
  ) { 
    this.forgotForm = new FormGroup({
      email: new FormControl('', [Validators.email, Validators.required])
    });
    this.validationMessages = validationMessages;
  }

  ngOnInit(): void {
      
  }

  public async onSubmit(e: SubmitEvent): Promise<void> {
    e.preventDefault();
    const loader = await this.loadingCtrl.create({
      message: 'Sending email...'
    })
    loader.present();
    this.authService.forgotPassword(this.forgotForm.controls['email'].value).then(() => {
      loader.dismiss();
      this.sendComplete = true;
    }).catch((err) => {
      loader.dismiss();
      this.sendError = 'There was an issue with those details.  Please try again. ' + err.message;
    })
  }

}
