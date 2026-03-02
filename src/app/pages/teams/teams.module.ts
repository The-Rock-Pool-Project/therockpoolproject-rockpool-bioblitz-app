import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { IonicModule } from '@ionic/angular';

import { TeamsPageRoutingModule } from './teams-routing.module';

import { TeamsPage } from './teams.page';
import { ScoreHeadModule } from 'src/app/components/score-head/score-head.module';
import { ScoreRowModule } from 'src/app/components/score-row/score-row.module';
import { ThrottleDirectiveModule } from 'src/app/directives/throttle-click.module';

@NgModule({
  imports: [
    CommonModule,
    FormsModule,
    IonicModule,
    TeamsPageRoutingModule,
    ScoreHeadModule,
    ScoreRowModule,
    ThrottleDirectiveModule
  ],
  declarations: [TeamsPage]
})
export class TeamsPageModule {}
