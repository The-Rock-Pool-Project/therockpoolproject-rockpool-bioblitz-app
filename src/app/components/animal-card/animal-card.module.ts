import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { AnimalCardComponent } from './animal-card.component';
import { PointsCircleModule } from '../points-circle/points-circle.module';



@NgModule({
  declarations: [AnimalCardComponent],
  imports: [
    CommonModule,
    IonicModule,
    PointsCircleModule
  ],
  exports: [AnimalCardComponent]
})
export class AnimalCardModule { }
