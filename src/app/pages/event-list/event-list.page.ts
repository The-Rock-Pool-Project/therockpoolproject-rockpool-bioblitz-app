import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { EventService } from 'src/app/services/event/event.service';
import { StatsService } from 'src/app/services/stats/stats.service';
import { AppEvent } from 'src/app/models/event-domain';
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

  private allEvents: AppEvent[] = [];
  upcomingEvents: AppEvent[] = [];
  pastEvents: AppEvent[] = [];
  selectedTab: 'upcoming' | 'past' = 'upcoming';
  loadingEvents = true;
  searchTerm = '';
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

  get filteredUpcoming(): AppEvent[] {
    return this.filterEvents(this.upcomingEvents);
  }

  get filteredPast(): AppEvent[] {
    return this.filterEvents(this.pastEvents);
  }

  private filterEvents(list: AppEvent[]): AppEvent[] {
    const q = this.searchTerm.trim().toLowerCase();
    if (!q) return list;
    return list.filter((e) =>
      [e.title, e.location, e.description]
        .filter((s): s is string => !!s)
        .some((s) => s.toLowerCase().includes(q))
    );
  }

  private splitAndSortEvents() {
    const now = Date.now();
    const EVENT_DURATION_MS = 90 * 60 * 1000; // 90 minutes in ms

    const getEventEnd = (e: AppEvent): number => {
      if (e.endsAt) return new Date(e.endsAt).getTime();
      const start = e.startsAt ? new Date(e.startsAt) : new Date();
      return start.getTime() + EVENT_DURATION_MS;
    };

    this.upcomingEvents = this.allEvents
      .filter(e => getEventEnd(e) >= now)
      .sort((a, b) => getEventEnd(a) - getEventEnd(b));

    this.pastEvents = this.allEvents
      .filter(e => getEventEnd(e) < now)
      .sort((a, b) => getEventEnd(b) - getEventEnd(a));
  }

}
