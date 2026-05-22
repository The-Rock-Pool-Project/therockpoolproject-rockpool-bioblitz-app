import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { ModalController } from '@ionic/angular';
import { DiscoveryFlowPage } from '../discovery-flow/discovery-flow.page';
import { EventService } from 'src/app/services/event/event.service';
import { ActivatedRoute } from '@angular/router';
import { AppEvent } from 'src/app/models/event-domain';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { InatDataService } from 'src/app/services/inat-data/inat-data.service';


@Component({
    selector: 'app-observations',
    templateUrl: './observations.page.html',
    styleUrls: ['./observations.page.scss'],
    standalone: false
})
export class ObservationsPage implements OnInit, OnDestroy {
  private modalCtrl = inject(ModalController);
  private eventService = inject(EventService);
  private route = inject(ActivatedRoute);
  private inatDataService = inject(InatDataService);

  // Every observation for the event's project, newest first.
  observations$!: Observable<any[]>;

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

    if (this.event?.slug) {
      this.observations$ = this.inatDataService
        .getFirebaseObservationsByEvent(this.event.slug)
        .pipe(map((obs) => [...obs].sort((a, b) => this.obsTime(b) - this.obsTime(a))));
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

  /**
   * Milliseconds for an observation's timestamp — tolerant of Firestore
   * Timestamps, `{ seconds }` shapes, and plain Date / ISO values.
   */
  private obsTime(o: any): number {
    const t = o?.timestamp;
    if (!t) return 0;
    if (typeof t.toMillis === 'function') return t.toMillis();
    if (typeof t.seconds === 'number') return t.seconds * 1000;
    return new Date(t).getTime();
  }
}
