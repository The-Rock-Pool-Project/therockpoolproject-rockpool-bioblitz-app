import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';

import { IonicModule } from '@ionic/angular';

import { MePageRoutingModule } from './me-routing.module';

import { BadgeMarkModule } from 'src/app/components/badge-mark/badge-mark.module';
import { MePage } from './me.page';

@NgModule({
  imports: [
    CommonModule,
    FormsModule,
    IonicModule,
    ReactiveFormsModule,
    MePageRoutingModule,
    BadgeMarkModule,
  ],
  declarations: [MePage]
})
export class MePageModule {}
