import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ScoreHeadComponent } from './score-head.component';
import { IonicModule } from '@ionic/angular';



@NgModule({
  declarations: [ScoreHeadComponent],
  imports: [
    CommonModule,
    IonicModule
  ],
  exports: [ScoreHeadComponent]
})
export class ScoreHeadModule { }
