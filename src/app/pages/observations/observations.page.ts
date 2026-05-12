import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { ModalController } from '@ionic/angular';
import { DiscoveryFlowPage } from '../discovery-flow/discovery-flow.page';
import { AuthService } from 'src/app/services/auth/auth.service';
import { EventService } from 'src/app/services/event/event.service';
import { ActivatedRoute } from '@angular/router';
import { AppEvent } from 'src/app/models/event-domain';
import { TeamService } from 'src/app/services/team/team.service';
import { UserService } from 'src/app/services/user/user.service';
import { Observable, firstValueFrom } from 'rxjs';
import { Firestore, collection, collectionData, query, where } from '@angular/fire/firestore';
import { InatDataService } from 'src/app/services/inat-data/inat-data.service';


@Component({
    selector: 'app-observations',
    templateUrl: './observations.page.html',
    styleUrls: ['./observations.page.scss'],
    standalone: false
})
export class ObservationsPage implements OnInit, OnDestroy {
  private modalCtrl = inject(ModalController);
  private authService = inject(AuthService);
  private eventService = inject(EventService);
  private route = inject(ActivatedRoute);
  private teamService = inject(TeamService);
  private inatDataService = inject(InatDataService);

  selectedTab: string = 'me';

  // Observable lists for the current user and their team
  userObservations$!: Observable<any[]>;
  teamObservations$!: Observable<any[]>;

  event: AppEvent | undefined;
  canObserve: boolean = true;

  start: Date | undefined;
  end: Date | undefined;

  updateCountdown: number = 60;
  timerDisplay: string = '...';

  private intervalId: any;

  async ngOnInit() {
    const slug = this.route.snapshot.paramMap.get('event');
    if (slug) {
      this.event = await this.eventService.getCurrentEvent(slug);
      this.start = this.eventService.startTime;
      this.end = this.eventService.endTime;
    }

    const userId = this.authService.getCurrentUserUid();
    const team = await firstValueFrom(this.teamService.currentTeam);

    if (this.event?.slug && userId) {
      const { userObservations$, teamObservations$ } =
        this.inatDataService.getUserAndTeamObservations(
          this.event.slug,
          userId,
          team?.code
        );
      if (userObservations$) this.userObservations$ = userObservations$;
      if (teamObservations$) this.teamObservations$ = teamObservations$;
    }

    this.startTimerLoop();
  }

  ngOnDestroy(): void {
    clearInterval(this.intervalId);
  }

  startTimerLoop() {
    this.updateTimer();
    this.intervalId = setInterval(() => {
      this.updateTimer();
      const now = new Date();
      this.updateCountdown = 60 - now.getSeconds();
    }, 1000);
  }

  updateTimer() {
    const now = new Date();
    if (!this.start || !this.end) {
      this.timerDisplay = 'Not scheduled';
      this.canObserve = false;
      return;
    }

    if (now < this.start) {
      this.timerDisplay = 'Not started';
      this.canObserve = false;
      return;
    }

    const remaining = this.end.getTime() - now.getTime();
    if (remaining <= 0) {
      this.timerDisplay = '00:00';
      return;
    }

    const obsEnd = this.eventService.obsEndTime;
    if (obsEnd && obsEnd.getTime() - now.getTime() <= 0) {
      this.canObserve = false;
    }

    const mins = Math.floor(remaining / 60000);
    const secs = Math.floor((remaining % 60000) / 1000);
    this.timerDisplay = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    this.canObserve = true;
  }

  openINatApp() {
    const userAgent = navigator.userAgent || navigator.vendor;

    if (/android/i.test(userAgent)) {
      // Android deep link via intent
      window.location.href =
        'intent://observations#Intent;package=org.inaturalist.android;end;';
    } else if (/iPad|iPhone|iPod/.test(userAgent) && typeof (window as any).MSStream === 'undefined') {
      window.location.href = 'https://apps.apple.com/gb/app/inaturalist-classic/id421397028';
    } else {
      // Desktop
      window.open('https://www.inaturalist.org/observations', '_blank');
    }
  }


  // Legacy loader (not currently in use)
  // async loadObservations() {
  //   try {
  //     this.loadingObs = true;
  //     const userId = this.authService.getCurrentUserUid();
  //     if (!userId) return;
  //
  //     const start = this.eventService.startTime;
  //     const end = this.eventService.endTime;
  //     const team = this.teamService.currentTeam.getValue();
  //     const ids = team && team.inatUsers ? team.inatUsers : [this.userService.userData?.inat_user_id];
  //     if (start && end) {
  //       this.teamObservations = await this.inatDataService.getObservations(ids, start, end);
  //     } else {
  //       this.teamObservations = await this.inatDataService.getObservations(ids);
  //     }
  //     this.userObservations = this.teamObservations.filter(
  //       (obs) => obs.userId == this.authService.getCurrentUserUid()
  //     );
  //     this.loadingObs = false;
  //   } catch (error) {
  //     console.error('Error loading observations:', error);
  //     this.loadingObs = false;
  //   }
  // }

  async openDiscoveryFlow() {
    const modal = await this.modalCtrl.create({
      component: DiscoveryFlowPage,
      cssClass: 'full-screen-modal',
    });
    await modal.present();

    const { data } = await modal.onDidDismiss();
    if (data?.completed) {
    }
  }
}
