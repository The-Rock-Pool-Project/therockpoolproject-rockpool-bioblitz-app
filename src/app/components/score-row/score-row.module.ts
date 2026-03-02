import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { ScoreRowComponent } from './score-row.component';
import { PointsCircleModule } from '../points-circle/points-circle.module';



@NgModule({
  declarations: [ScoreRowComponent],
  imports: [
    CommonModule,
    IonicModule,
    PointsCircleModule
  ],
  exports: [ScoreRowComponent]
})
export class ScoreRowModule { }
