import { NgModule } from '@angular/core';
import { Routes, RouterModule } from '@angular/router';

import { VerifyPage } from './verify.page';
import { EventPage } from './event/event.page';

const routes: Routes = [
  {
    path: '',
    component: VerifyPage
  },
  {
    path: ':event',
    children: [
      {
        path: '',
        loadChildren: () => import('./event/event.module').then( m => m.EventPageModule),
      },
      {
        path: 'teams/:team',
        loadChildren: () => import('./teams/teams.module').then( m => m.TeamsPageModule)
      },
      {
        path: 'taxons/:taxon',
        loadChildren: () => import('./taxon/taxon.module').then( m => m.TaxonPageModule)
      },
    ]
  }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class VerifyPageRoutingModule {}
