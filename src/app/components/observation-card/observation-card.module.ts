import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { ObservationCardComponent } from './observation-card.component';
import { PointsCircleModule } from '../points-circle/points-circle.module';



@NgModule({
  declarations: [ObservationCardComponent],
  imports: [
    CommonModule,
    IonicModule,
    PointsCircleModule
  ],
  exports: [ObservationCardComponent]
})
export class ObservationCardModule { }
