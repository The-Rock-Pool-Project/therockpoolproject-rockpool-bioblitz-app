import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';

import { IonicModule } from '@ionic/angular';

import { HubsPageRoutingModule } from './hubs-routing.module';

import { HubsPage } from './hubs.page';

@NgModule({
  imports: [
    CommonModule,
    FormsModule,
    IonicModule,
    FormsModule,
    ReactiveFormsModule,
    HubsPageRoutingModule
  ],
  declarations: [HubsPage]
})
export class HubsPageModule {}
