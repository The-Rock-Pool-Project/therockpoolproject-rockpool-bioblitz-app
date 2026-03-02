import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { PointsCircleComponent } from './points-circle.component';



@NgModule({
  declarations: [PointsCircleComponent],
  imports: [
    CommonModule,
    IonicModule
  ],
  exports: [PointsCircleComponent]
})
export class PointsCircleModule { }
