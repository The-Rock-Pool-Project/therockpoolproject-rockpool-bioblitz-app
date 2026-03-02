import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { CreatureCardComponent } from './creature-card.component';
import { PointsCircleModule } from '../points-circle/points-circle.module';



@NgModule({
  declarations: [CreatureCardComponent],
  imports: [
    CommonModule,
    IonicModule,
    PointsCircleModule
  ],
  exports: [CreatureCardComponent]
})
export class CreatureCardModule { }
