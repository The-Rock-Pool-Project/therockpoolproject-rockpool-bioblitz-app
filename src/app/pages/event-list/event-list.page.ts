import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { EventService } from 'src/app/services/event/event.service';
import { StatsService } from 'src/app/services/stats/stats.service';
import { UserService } from 'src/app/services/user/user.service';
import { AppEvent } from 'src/app/models/event-domain';
import { InatDataService } from 'src/app/services/inat-data/inat-data.service';

@Component({
    selector: 'app-event-list',
    templateUrl: './event-list.page.html',
    styleUrls: ['./event-list.page.scss'],
    standalone: false
})
export class EventListPage implements OnInit, OnDestroy {
  private eventService = inject(EventService);
  private statsService = inject(StatsService);
  private userService = inject(UserService);
  private inatService = inject(InatDataService);

  gamesPlayed = 0;
  totalObservations = 0;
  bestScore = 0;

  private allEvents: AppEvent[] = [];
  upcomingEvents: AppEvent[] = [];
  pastEvents: AppEvent[] = [];
  joinedEvents: AppEvent[] = [];
  selectedTab: 'mine' | 'upcoming' | 'past' = 'mine';
  loadingEvents = true;
  searchTerm = '';
  private destroy$ = new Subject<void>();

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
    const profile = this.userService.userData ?? await this.userService.getDetails(userId);
    const email = profile?.email;
    const joinedSlugs = email
      ? await this.eventService.getJoinedEventSlugs(email)
      : new Set<string>();
    this.splitAndSortEvents(joinedSlugs);
    this.loadingEvents = false;
  }

  onTabChange(tab: 'mine' | 'upcoming' | 'past') {
    this.selectedTab = tab;
  }

  async doRefresh(ev: CustomEvent) {
    try {
      this.eventService.clearEventCache();
      this.allEvents = await this.eventService.getEvents();
      const email = this.userService.userData?.email;
      const joinedSlugs = email
        ? await this.eventService.getJoinedEventSlugs(email)
        : new Set<string>();
      this.splitAndSortEvents(joinedSlugs);
    } finally {
      (ev.target as HTMLIonRefresherElement).complete();
    }
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  get filteredMine(): AppEvent[] {
    return this.filterEvents(this.joinedEvents);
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

  private splitAndSortEvents(joinedSlugs: Set<string> = new Set()) {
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

    const joinedUpcoming = this.upcomingEvents.filter(e => joinedSlugs.has(e.slug));
    const joinedPast = this.pastEvents.filter(e => joinedSlugs.has(e.slug));
    this.joinedEvents = [...joinedUpcoming, ...joinedPast];
  }

}
