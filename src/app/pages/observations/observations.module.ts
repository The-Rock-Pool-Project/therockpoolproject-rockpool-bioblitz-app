import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { IonicModule } from '@ionic/angular';

import { ObservationsPageRoutingModule } from './observations-routing.module';

import { ObservationsPage } from './observations.page';
import {CreatureCardModule} from "../../components/creature-card/creature-card.module";
import { ObservationCardModule } from 'src/app/components/observation-card/observation-card.module';

@NgModule({
    imports: [
        CommonModule,
        FormsModule,
        IonicModule,
        ObservationsPageRoutingModule,
        ObservationCardModule
    ],
  declarations: [ObservationsPage]
})
export class ObservationsPageModule {}
