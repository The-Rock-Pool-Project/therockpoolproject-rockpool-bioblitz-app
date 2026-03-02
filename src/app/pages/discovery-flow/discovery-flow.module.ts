import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { IonicModule } from '@ionic/angular';

import { DiscoveryFlowPageRoutingModule } from './discovery-flow-routing.module';

import { DiscoveryFlowPage } from './discovery-flow.page';

import { AnimalCardModule} from "../../components/animal-card/animal-card.module";
import { CategoryCardModule } from 'src/app/components/category-card/category-card.module';

@NgModule({
  imports: [
    CommonModule,
    FormsModule,
    IonicModule,
    DiscoveryFlowPageRoutingModule,
    AnimalCardModule,
    CategoryCardModule
  ],
  declarations: [DiscoveryFlowPage]
})
export class DiscoveryFlowPageModule {}
