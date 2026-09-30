import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { LatestBioblitzComponent } from './latest-bioblitz.component';
import { StatBarModule } from '../stat-bar/stat-bar.module';

@NgModule({
  declarations: [LatestBioblitzComponent],
  imports: [CommonModule, RouterModule, StatBarModule],
  exports: [LatestBioblitzComponent],
})
export class LatestBioblitzModule { }
