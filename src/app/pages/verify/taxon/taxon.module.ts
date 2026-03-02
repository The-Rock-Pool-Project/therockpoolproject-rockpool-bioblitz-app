import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { IonicModule } from '@ionic/angular';

import { TaxonPageRoutingModule } from './taxon-routing.module';

import { TaxonPage } from './taxon.page';
import { ObservationCardModule } from 'src/app/components/observation-card/observation-card.module';

@NgModule({
  imports: [
    CommonModule,
    FormsModule,
    IonicModule,
    TaxonPageRoutingModule,
    ObservationCardModule
  ],
  declarations: [TaxonPage]
})
export class TaxonPageModule {}
