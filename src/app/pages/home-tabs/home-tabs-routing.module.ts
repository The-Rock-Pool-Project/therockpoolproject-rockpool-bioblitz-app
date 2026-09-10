import { NgModule } from '@angular/core';
import { redirectUnauthorizedTo } from '@angular/fire/auth-guard';
import { RouterModule, Routes } from '@angular/router';
import { environment } from 'src/environments/environment';

import { HomeTabsPage } from './home-tabs.page';

const redirectToLogin = () => redirectUnauthorizedTo(['/landing']);

const isFake = environment.isFake;


const routes: Routes = [
  {
    path: '',
    component: HomeTabsPage,
    children: [
      {
        path: '',
        redirectTo: 'event-list',
        pathMatch: 'full',
      },
      {
        path: 'event-list',
        loadChildren: () => import('../event-list/event-list.module').then(m => m.EventListPageModule),
      },
      {
        path: 'me',
        loadChildren: () => import('../me/me.module').then(m => m.MePageModule),
      },
      {
        path: 'hubs',
        loadChildren: () => import('../hubs/hubs.module').then(m => m.HubsPageModule),
      },
    ]
  }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class HomeTabsPageRoutingModule {}
