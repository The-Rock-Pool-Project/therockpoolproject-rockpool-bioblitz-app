import { ErrorHandler, NgModule, importProvidersFrom } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';
import { RouteReuseStrategy } from '@angular/router';
import { IonicModule, IonicRouteStrategy } from '@ionic/angular';
import { ServiceWorkerModule } from '@angular/service-worker';
import * as Sentry from '@sentry/angular';

import { AppComponent } from './app.component';
import { EventStatsService } from './services/event-stats/event-stats.service';
import { AppRoutingModule } from './app-routing.module';
import { environment } from 'src/environments/environment';
import { PwaInstallBannerModule } from './components/pwa-install-banner/pwa-install-banner.module';

import { getApp, initializeApp, provideFirebaseApp } from '@angular/fire/app';
import { getAuth, provideAuth } from '@angular/fire/auth';
import { getAnalytics, provideAnalytics, ScreenTrackingService, UserTrackingService } from '@angular/fire/analytics';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, provideFirestore } from '@angular/fire/firestore';
import { getFunctions, provideFunctions } from '@angular/fire/functions';
import { getMessaging, provideMessaging } from '@angular/fire/messaging';
import { getStorage, provideStorage } from '@angular/fire/storage';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

import { AuthService } from './services/auth/auth.service';
import { UserService } from './services/user/user.service';
import { EventService } from './services/event/event.service';
import { TeamService } from './services/team/team.service';
import { InatDataService } from './services/inat-data/inat-data.service';
import { InatAuthService } from './services/inat-auth/inat-auth.service';
import { StatsService } from './services/stats/stats.service';
import { HubStatsService } from './services/hub-stats/hub-stats.service';
import { BadgeService } from './services/badges/badge.service';
import { MemberService } from './services/member/member.service';
import { InatCountsService } from './services/inat-counts/inat-counts.service';
import { OfflineQueueService } from './services/offline-queue/offline-queue.service';

import {
  MockAuthService,
  MockUserService,
  MockEventService,
  MockTeamService,
  MockInatDataService,
  MockInatAuthService,
  MockStatsService,
  MockHubStatsService,
  MockEventStatsService,
  MockBadgeService,
  MockMemberService,
  MockInatCountsService,
  MockOfflineQueueService,
} from './mocks';

const firebaseProviders = [
  provideFirebaseApp(() => initializeApp(environment.firebase)),
  provideAuth(() => getAuth()),
  provideFirestore(() => initializeFirestore(getApp(), {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  })),
  provideFunctions(() => getFunctions(getApp(), 'europe-west2')),
  provideStorage(() => getStorage()),
  provideHttpClient(withInterceptorsFromDi()),
];

const prodOnlyProviders = environment.isFake
  ? []
  : [
      provideAnalytics(() => getAnalytics()),
      ScreenTrackingService,
      provideMessaging(() => getMessaging()),
    ];

const mockProviders = environment.isFake
  ? [
      { provide: AuthService, useClass: MockAuthService },
      { provide: UserService, useClass: MockUserService },
      { provide: EventService, useClass: MockEventService },
      { provide: TeamService, useClass: MockTeamService },
      { provide: EventStatsService, useClass: MockEventStatsService },
      { provide: InatDataService, useClass: MockInatDataService },
      { provide: InatAuthService, useClass: MockInatAuthService },
      { provide: StatsService, useClass: MockStatsService },
      { provide: HubStatsService, useClass: MockHubStatsService },
      { provide: BadgeService, useClass: MockBadgeService },
      { provide: MemberService, useClass: MockMemberService },
      { provide: InatCountsService, useClass: MockInatCountsService },
      { provide: OfflineQueueService, useClass: MockOfflineQueueService },
    ]
  : [];

@NgModule({
  declarations: [AppComponent],
  imports: [
    BrowserModule,
    IonicModule.forRoot({
    mode: 'ios'
    }),
    AppRoutingModule,
    PwaInstallBannerModule,
    ServiceWorkerModule.register('ngsw-worker.js', {
      enabled: environment.production,
      registrationStrategy: 'registerWhenStable:30000'
    })
  ],
  providers: [
    { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
    { provide: ErrorHandler, useValue: Sentry.createErrorHandler() },
    ...firebaseProviders,
    ...prodOnlyProviders,
    ...mockProviders,
 ],
  bootstrap: [AppComponent],
})
export class AppModule {}
