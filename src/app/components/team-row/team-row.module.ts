import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { TeamRowComponent } from './team-row.component';
import { PointsCircleModule } from '../points-circle/points-circle.module';

@NgModule({
  declarations: [TeamRowComponent],
  imports: [
    CommonModule,
    IonicModule,
    PointsCircleModule
  ],
  exports: [TeamRowComponent]
})
export class TeamRowModule { }
