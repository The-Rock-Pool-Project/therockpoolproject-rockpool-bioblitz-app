import { NgModule } from '@angular/core';
import { AuthGuard, redirectLoggedInTo, redirectUnauthorizedTo } from '@angular/fire/auth-guard';
import { PreloadAllModules, RouterModule, Routes } from '@angular/router';
import { environment } from 'src/environments/environment';

import { adminGuard } from './guards/admin.guard';
import { memberGuard } from './guards/member.guard';

const redirectToLogin = () => redirectUnauthorizedTo(['/landing']);
const redirectLoggedInToHome = () => redirectLoggedInTo(['/home']);

const isFake = environment.isFake;

export const routes: Routes = [
  {
    path: '',
    redirectTo: '/home',
    pathMatch: 'full',
  },
  {
    path: 'login',
    ...(!isFake && { canActivate: [AuthGuard], data: { authGuardPipe: redirectLoggedInToHome } }),
    loadChildren: () => import('./pages/login/login.module').then( m => m.LoginModule)
  },
  {
    path: 'forgot-password',
    ...(!isFake && { canActivate: [AuthGuard], data: { authGuardPipe: redirectLoggedInToHome } }),
    loadChildren: () => import('./pages/forgot-password/forgot-password.module').then( m => m.ForgotPasswordModule)
  },
  {
    path: 'landing',
    ...(!isFake && { canActivate: [AuthGuard], data: { authGuardPipe: redirectLoggedInToHome } }),
    loadChildren: () => import('./pages/landing/landing.module').then( m => m.LandingModule)
  },
  {
    path: 'event',
    ...(!isFake && { canActivate: [AuthGuard, memberGuard], data: { authGuardPipe: redirectToLogin } }),
    loadChildren: () => import('./pages/event-tabs/event-tabs.module').then( m => m.EventTabsPageModule)
  },
  {
    path: 'auth/success',
    loadChildren: () => import('./pages/auth/success/success.module').then( m => m.SuccessPageModule)
  },
  {
    path: 'register',
    ...(!isFake && { canActivate: [AuthGuard], data: { authGuardPipe: redirectToLogin } }),
    loadChildren: () => import('./pages/register/register.module').then( m => m.RegisterPageModule)
  },
  {
    path: 'home',
    ...(!isFake && { canActivate: [AuthGuard, memberGuard], data: { authGuardPipe: redirectToLogin } }),
    loadChildren: () => import('./pages/home-tabs/home-tabs.module').then( m => m.HomeTabsPageModule)
  },
  {
    path: 'template',
    loadChildren: () => import('./pages/template/template.module').then( m => m.TemplatePageModule)
  },
  {
    // A ROOT route, not a child of home-tabs: ion-tabs only draws the tab bar
    // for its own children, and inside one hub the three tabs no longer
    // describe where you are.
    path: 'hub/:hubId',
    ...(!isFake && { canActivate: [AuthGuard, memberGuard], data: { authGuardPipe: redirectToLogin } }),
    loadChildren: () => import('./pages/hub/hub.module').then( m => m.HubPageModule)
  },
  {
    path: 'profile',
    ...(!isFake && { canActivate: [AuthGuard, memberGuard], data: { authGuardPipe: redirectToLogin } }),
    loadChildren: () => import('./pages/profile/profile.module').then( m => m.ProfilePageModule)
  },
  {
    path: 'share-app',
    ...(!isFake && { canActivate: [AuthGuard, memberGuard], data: { authGuardPipe: redirectToLogin } }),
    loadChildren: () => import('./pages/share-app/share-app.module').then( m => m.ShareAppPageModule)
  },
  {
    path: 'policies',
    ...(!isFake && { canActivate: [AuthGuard, memberGuard], data: { authGuardPipe: redirectToLogin } }),
    loadChildren: () => import('./pages/policies/policies.module').then( m => m.PoliciesPageModule)
  },
  {
    path: 'discovery-flow',
    loadChildren: () => import('./pages/discovery-flow/discovery-flow.module').then( m => m.DiscoveryFlowPageModule)
  },
  {
    path: 'filter-modal',
    loadChildren: () => import('./pages/filter-modal/filter-modal.module').then( m => m.FilterModalPageModule)
  },
  {
    path: 'team-modal',
    loadChildren: () => import('./pages/team-modal/team-modal.module').then( m => m.TeamModalPageModule)
  },
  {
    // Presented as a modal from the Achievements grid, never navigated to.
    // The route exists because that is how every modal page here is wired.
    path: 'badge-detail',
    loadChildren: () => import('./pages/badge-detail/badge-detail.module').then( m => m.BadgeDetailPageModule)
  },
  {
    path: 'verify',
    ...(!isFake && { canActivate: [AuthGuard, memberGuard], data: { authGuardPipe: redirectToLogin } }),
    loadChildren: () => import('./pages/verify/verify.module').then( m => m.VerifyPageModule)
  },
  {
    path: 'scoring-demo',
    ...(!isFake && { canActivate: [AuthGuard, adminGuard, memberGuard], data: { authGuardPipe: redirectToLogin } }),
    loadChildren: () => import('./pages/scoring-demo/scoring-demo.module').then(m => m.ScoringDemoPageModule)
  },
  {
    // Catch-all. Must stay last, as routes match in order. Hosting rewrites
    // every path to index.html, so without this a stale link shows a blank
    // page.
    path: '**',
    redirectTo: '',
  }
];


@NgModule({
  imports: [
    RouterModule.forRoot(routes, { preloadingStrategy: PreloadAllModules, paramsInheritanceStrategy: 'always' })
  ],
  exports: [RouterModule]
})
export class AppRoutingModule { }
