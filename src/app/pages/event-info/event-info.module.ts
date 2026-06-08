import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { IonicModule } from '@ionic/angular';

import { EventInfoPageRoutingModule } from './event-info-routing.module';

import { EventInfoPage } from './event-info.page';
import { TeamModalPageModule } from '../team-modal/team-modal.module';
import { LinkifyPipeModule } from '../../pipes/linkify.module';

@NgModule({
  imports: [
    CommonModule,
    FormsModule,
    IonicModule,
    EventInfoPageRoutingModule,
    TeamModalPageModule,
    LinkifyPipeModule
  ],
  declarations: [EventInfoPage]
})
export class EventInfoPageModule {}
