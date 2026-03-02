import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { IonicModule } from '@ionic/angular';

import { GuidePageRoutingModule } from './guide-routing.module';

import { GuidePage } from './guide.page';
import { CreatureCardModule } from 'src/app/components/creature-card/creature-card.module';
import { ScoreHeadModule } from 'src/app/components/score-head/score-head.module';

@NgModule({
  imports: [
    CommonModule,
    FormsModule,
    IonicModule,
    GuidePageRoutingModule,
    CreatureCardModule,
    ScoreHeadModule
  ],
  declarations: [GuidePage]
})
export class GuidePageModule {}
