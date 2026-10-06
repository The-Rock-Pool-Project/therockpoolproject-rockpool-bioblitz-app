import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { IonicModule } from '@ionic/angular';

import { BadgeDetailPageRoutingModule } from './badge-detail-routing.module';

import { BadgeDetailPage } from './badge-detail.page';
import { BadgeMarkModule } from 'src/app/components/badge-mark/badge-mark.module';

@NgModule({
  imports: [
    CommonModule,
    FormsModule,
    IonicModule,
    BadgeDetailPageRoutingModule,
    BadgeMarkModule
  ],
  declarations: [BadgeDetailPage]
})
export class BadgeDetailPageModule {}
