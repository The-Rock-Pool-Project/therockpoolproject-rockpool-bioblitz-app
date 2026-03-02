import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CreatureHeadComponent } from './creature-head.component';
import { IonicModule } from '@ionic/angular';



@NgModule({
  declarations: [CreatureHeadComponent],
  imports: [
    CommonModule,
    IonicModule
  ],
  exports: [CreatureHeadComponent]
})
export class CreatureHeadModule { }
