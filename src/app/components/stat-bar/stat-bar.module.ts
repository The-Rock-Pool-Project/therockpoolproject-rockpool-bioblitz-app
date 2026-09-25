import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { StatBarComponent } from './stat-bar.component';

@NgModule({
  declarations: [StatBarComponent],
  imports: [CommonModule, IonicModule],
  exports: [StatBarComponent],
})
export class StatBarModule { }
