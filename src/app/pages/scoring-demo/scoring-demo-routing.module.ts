import { NgModule } from '@angular/core';
import { Routes, RouterModule } from '@angular/router';
import { ScoringDemoPage } from './scoring-demo.page';
import { ScoringDemoManualPage } from './scoring-demo-manual.page';

const routes: Routes = [
  { path: '', component: ScoringDemoPage },
  { path: 'manual', component: ScoringDemoManualPage },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class ScoringDemoPageRoutingModule {}
