import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { ResultsPageRoutingModule } from './results-routing.module';
import { ResultsPage } from './results.page';
import { ScoreHeadModule } from 'src/app/components/score-head/score-head.module';
import { ScoreRowModule } from 'src/app/components/score-row/score-row.module';
import { TeamRowModule } from 'src/app/components/team-row/team-row.module';
import { FormsModule } from '@angular/forms';
import {TeamHeadModule} from "../../components/team-head/team-head.module";
import { CreatureHeadModule } from 'src/app/components/creature-head/creature-head.module';
import { CreatureCardModule } from 'src/app/components/creature-card/creature-card.module';


@NgModule({
  declarations: [ResultsPage],
  imports: [
    CommonModule,
    IonicModule,
    ResultsPageRoutingModule,
    FormsModule,
    ScoreHeadModule,
    ScoreRowModule,
    TeamRowModule,
    TeamHeadModule,
    CreatureHeadModule,
    CreatureCardModule
  ]
})
export class ResultsPageModule {}
