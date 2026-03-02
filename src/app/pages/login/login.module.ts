import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { LoginPage } from './login.page';
import { LoginPageRoutingModule } from './login-routing.module';


@NgModule({
  declarations: [LoginPage],
  imports: [
    IonicModule,
    CommonModule, 
    FormsModule, 
    ReactiveFormsModule,
    LoginPageRoutingModule
  ]
})
export class LoginModule { }
