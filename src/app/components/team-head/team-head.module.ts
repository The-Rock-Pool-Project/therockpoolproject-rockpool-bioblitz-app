import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { TeamHeadComponent } from './team-head.component';

@NgModule({
  declarations: [TeamHeadComponent],
  imports: [CommonModule, IonicModule],
  exports: [TeamHeadComponent]
})
export class TeamHeadModule {}
