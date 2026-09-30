import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';

import { IonicModule } from '@ionic/angular';

import { MePageRoutingModule } from './me-routing.module';

import { BadgeMarkModule } from 'src/app/components/badge-mark/badge-mark.module';
import { StatBarModule } from 'src/app/components/stat-bar/stat-bar.module';
import { VerifyStripModule } from 'src/app/components/verify-strip/verify-strip.module';
import { MePage } from './me.page';
import { LatestBioblitzModule } from 'src/app/components/latest-bioblitz/latest-bioblitz.module';

@NgModule({
  imports: [
    LatestBioblitzModule,
    CommonModule,
    FormsModule,
    IonicModule,
    ReactiveFormsModule,
    MePageRoutingModule,
    BadgeMarkModule,
    StatBarModule,
    VerifyStripModule,
  ],
  declarations: [MePage]
})
export class MePageModule {}
