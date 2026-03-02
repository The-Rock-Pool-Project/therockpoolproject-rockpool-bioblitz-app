import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { IonicModule } from '@ionic/angular';

import { TemplatePageRoutingModule } from './template-routing.module';

import { TemplatePage } from './template.page';
import { PointsCircleModule } from 'src/app/components/points-circle/points-circle.module';
import { ScoreRowModule } from 'src/app/components/score-row/score-row.module';
import { ScoreHeadModule } from 'src/app/components/score-head/score-head.module';
import { CreatureCardModule } from 'src/app/components/creature-card/creature-card.module';
import { ObservationCardModule } from 'src/app/components/observation-card/observation-card.module';

@NgModule({
  imports: [
    CommonModule,
    FormsModule,
    IonicModule,
    TemplatePageRoutingModule,
    PointsCircleModule,
    ScoreRowModule,
    ScoreHeadModule,
    CreatureCardModule,
    ObservationCardModule
  ],
  declarations: [TemplatePage]
})
export class TemplatePageModule {}
