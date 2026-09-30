import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { LatestBioblitzComponent } from './latest-bioblitz.component';

@NgModule({
  declarations: [LatestBioblitzComponent],
  imports: [CommonModule, RouterModule],
  exports: [LatestBioblitzComponent],
})
export class LatestBioblitzModule { }
