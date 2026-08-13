import { PreloadAllModules, RouterModule, Routes } from '@angular/router';
import { AuthGuard, redirectLoggedInTo, redirectUnauthorizedTo } from '@angular/fire/auth-guard';
import { NgModule } from '@angular/core';
import { userDataGuard } from './guards/user-data.guard';
import { adminGuard } from './guards/admin.guard';
import { memberGuard } from './guards/member.guard';
import { environment } from 'src/environments/environment';

const redirectToLogin = () => redirectUnauthorizedTo(['/landing']);
const redirectLoggedInToHome = () => redirectLoggedInTo(['/event-list']);

const isFake = environment.isFake;

export const routes: Routes = [
  {
    path: '',
    redirectTo: '/event-list',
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
    loadChildren: () => import('./pages/tabs/tabs.module').then( m => m.TabsPageModule)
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
    path: 'event-list',
    ...(!isFake && { canActivate: [AuthGuard, memberGuard], data: { authGuardPipe: redirectToLogin } }),
    loadChildren: () => import('./pages/event-list/event-list.module').then( m => m.EventListPageModule)
  },
  {
    path: 'template',
    loadChildren: () => import('./pages/template/template.module').then( m => m.TemplatePageModule)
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
    // Catch-all — MUST stay last, as Angular matches routes in order.
    //
    // Without it an unmatched URL renders nothing at all: Firebase Hosting
    // rewrites every path to index.html, the app boots, matches no route and
    // draws a blank page. Shared and bookmarked links are exactly where stale
    // or malformed paths turn up, so silence is the wrong failure mode.
    //
    // Redirecting to '' sends people somewhere sensible in both states — the
    // event list when signed in, the landing page when not.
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
