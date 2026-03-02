import { NgModule } from '@angular/core';
import { Routes, RouterModule } from '@angular/router';

import { TabsPage } from './tabs.page';
import { AuthGuard, redirectUnauthorizedTo } from '@angular/fire/auth-guard';
import { teamGuard } from 'src/app/guards/team-guard.guard';

const redirectToLogin = () => redirectUnauthorizedTo(['/landing']);

const routes: Routes = [
  {
    path: ':event',
    component: TabsPage,
    children: [
      {
        path: '',
        redirectTo: 'observations',
        pathMatch: 'full',
      },
      {
        path: 'event-info',
        canActivate: [AuthGuard, teamGuard],
        data: { authGuardPipe: redirectToLogin },
        loadChildren: () => import('../event-info/event-info.module').then(m => m.EventInfoPageModule),
      },
      {
        path: 'observations',
        canActivate: [AuthGuard, teamGuard],
        data: { authGuardPipe: redirectToLogin },
        loadChildren: () => import('../observations/observations.module').then(m => m.ObservationsPageModule),
      },
      {
        path: 'team',
        canActivate: [AuthGuard, teamGuard],
        data: { authGuardPipe: redirectToLogin },
        loadChildren: () => import('../teams/teams.module').then(m => m.TeamsPageModule),
      },
      {
        path: 'guide',
        canActivate: [AuthGuard, teamGuard],
        data: { authGuardPipe: redirectToLogin },
        loadChildren: () => import('../guide/guide.module').then(m => m.GuidePageModule),
      }
    ]
  }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule],
})
export class TabsPageRoutingModule {}
