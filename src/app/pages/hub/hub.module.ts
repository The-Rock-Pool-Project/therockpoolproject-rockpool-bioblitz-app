import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { IonicModule } from '@ionic/angular';

import { StatBarModule } from 'src/app/components/stat-bar/stat-bar.module';
import { VerifyStripModule } from 'src/app/components/verify-strip/verify-strip.module';
import { HubPageRoutingModule } from './hub-routing.module';
import { HubPage } from './hub.page';
import { LatestBioblitzModule } from 'src/app/components/latest-bioblitz/latest-bioblitz.module';

@NgModule({
  imports: [
    LatestBioblitzModule,
    CommonModule,
    FormsModule,
    IonicModule,
    HubPageRoutingModule,
    StatBarModule,
    VerifyStripModule,
  ],
  declarations: [HubPage],
})
export class HubPageModule {}
