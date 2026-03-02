import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { EventItemComponent } from './event-item.component';
import { IonicModule } from '@ionic/angular';



@NgModule({
  declarations: [EventItemComponent],
  imports: [
    CommonModule,
    IonicModule
  ],
  exports: [EventItemComponent]
})
export class EventItemModule { }
