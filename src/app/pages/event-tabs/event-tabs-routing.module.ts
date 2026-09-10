import { NgModule } from '@angular/core';
import { AuthGuard, redirectUnauthorizedTo } from '@angular/fire/auth-guard';
import { RouterModule, Routes } from '@angular/router';
import { environment } from 'src/environments/environment';

import { EventTabsPage } from './event-tabs.page';

const redirectToLogin = () => redirectUnauthorizedTo(['/landing']);

const isFake = environment.isFake;
// Per-event team gating was lifted in May 2026 (commit f8671cc removed it
// from /observations; the residual `teamGuard` short-circuited to true on
// every other tab anyway). Tabs only need an auth check now — anyone
// signed in can browse past events they didn't join.
const tabGuards = isFake ? [] : [AuthGuard];
const tabData = isFake ? {} : { authGuardPipe: redirectToLogin };

const routes: Routes = [
  {
    path: ':event',
    component: EventTabsPage,
    children: [
      {
        path: '',
        redirectTo: 'observations',
        pathMatch: 'full',
      },
      {
        path: 'event-info',
        canActivate: tabGuards,
        data: tabData,
        loadChildren: () => import('../event-info/event-info.module').then(m => m.EventInfoPageModule),
      },
      {
        path: 'observations',
        canActivate: isFake ? [] : [AuthGuard],
        data: tabData,
        loadChildren: () => import('../observations/observations.module').then(m => m.ObservationsPageModule),
      },
      {
        path: 'team',
        canActivate: tabGuards,
        data: tabData,
        loadChildren: () => import('../teams/teams.module').then(m => m.TeamsPageModule),
      },
      {
        path: 'results',
        canActivate: tabGuards,
        data: tabData,
        loadChildren: () => import('../results/results.module').then(m => m.ResultsPageModule),
      },
      {
        path: 'guide',
        canActivate: tabGuards,
        data: tabData,
        loadChildren: () => import('../guide/guide.module').then(m => m.GuidePageModule),
      }
    ]
  }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class EventTabsPageRoutingModule {}
