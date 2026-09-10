import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';

import { EventTabsPageRoutingModule } from './event-tabs-routing.module';
import { EventTabsPage } from './event-tabs.page';

@NgModule({
  imports: [
    CommonModule,
    FormsModule,
    IonicModule,
    EventTabsPageRoutingModule
  ],
  declarations: [EventTabsPage]
})
export class EventTabsPageModule {}
