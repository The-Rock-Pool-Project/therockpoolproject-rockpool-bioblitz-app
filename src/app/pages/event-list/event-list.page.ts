import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { EventService } from 'src/app/services/event/event.service';
import { StatsService } from 'src/app/services/stats/stats.service';
import { WebflowEvent } from 'src/app/models/event';
import { InatDataService } from 'src/app/services/inat-data/inat-data.service';

@Component({
  selector: 'app-event-list',
  templateUrl: './event-list.page.html',
  styleUrls: ['./event-list.page.scss'],
})
export class EventListPage implements OnInit, OnDestroy {
  gamesPlayed = 0;
  totalObservations = 0;
  bestScore = 0;

  private allEvents: WebflowEvent[] = [];
  upcomingEvents: WebflowEvent[] = [];
  pastEvents: WebflowEvent[] = [];
  selectedTab: 'upcoming' | 'past' = 'upcoming';
  loadingEvents = true;
  private destroy$ = new Subject<void>();

  constructor(
    private eventService: EventService,
    private statsService: StatsService,
    private inatService: InatDataService
  ) {}

  async ngOnInit() {
    const userId = await this.statsService.getCurrentUserId();
    const userData = await this.statsService.getUserData(userId);
    this.inatService.obsWatchByProp('userId', userId)
      .pipe(takeUntil(this.destroy$))
      .subscribe((res) => {
        this.totalObservations = res || 0;
      });
    if (userData) {
      const teamsMap = userData['teams'] || {};
      this.gamesPlayed = Object.keys(teamsMap).length;
    }

    const best = await this.statsService.getBestScoreForUser(userId);
    this.bestScore = best ?? 0;

    this.allEvents = await this.eventService.getEvents();
    this.splitAndSortEvents();
    this.loadingEvents = false;
  }

  onTabChange(tab: 'upcoming' | 'past') {
    this.selectedTab = tab;
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private splitAndSortEvents() {
    const now = Date.now();
    const key = 'exact-time-the-blitz-game-will-start';
    const EVENT_DURATION_MS = 90 * 60 * 1000; // 90 minutes in ms

    const getEventEnd = (e: WebflowEvent): number => {
      const startRaw = (e.fieldData as any)[key] as Date | string | undefined;
      let start: Date;
      if (startRaw) {
        start = startRaw instanceof Date ? startRaw : new Date(startRaw);
      } else {
        start = new Date(); // fallback: today
      }
      return new Date(start.getTime() + EVENT_DURATION_MS).getTime();
    };

    this.upcomingEvents = this.allEvents
      .filter(e => getEventEnd(e) >= now)
      .sort((a, b) => getEventEnd(a) - getEventEnd(b));

    this.pastEvents = this.allEvents
      .filter(e => getEventEnd(e) < now)
      .sort((a, b) => getEventEnd(b) - getEventEnd(a));
  }

}
