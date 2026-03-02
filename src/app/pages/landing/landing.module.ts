import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { LandingPage } from './landing.page';
import { LandingPageRoutingModule } from './landing-routing.module';


@NgModule({
  declarations: [LandingPage],
  imports: [
    IonicModule,
    CommonModule,
    LandingPageRoutingModule
  ]
})
export class LandingModule { }
