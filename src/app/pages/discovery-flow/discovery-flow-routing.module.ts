import { NgModule } from '@angular/core';
import { Routes, RouterModule } from '@angular/router';

import { DiscoveryFlowPage } from './discovery-flow.page';

const routes: Routes = [
  {
    path: '',
    component: DiscoveryFlowPage
  }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class DiscoveryFlowPageRoutingModule {}
