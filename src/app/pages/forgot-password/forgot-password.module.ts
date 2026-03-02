import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ForgotPasswordPageRoutingModule } from './forgot-password-routing.module';
import { IonicModule } from '@ionic/angular'; 
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { ForgotPasswordPage } from './forgot-password.page';


@NgModule({
  declarations: [ForgotPasswordPage],
  imports: [
    CommonModule,
    IonicModule,
    FormsModule,
    ReactiveFormsModule,
    ForgotPasswordPageRoutingModule
  ]
})
export class ForgotPasswordModule { }
