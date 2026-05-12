import { Component, OnInit, inject } from '@angular/core';
import { AppEvent } from 'src/app/models/event-domain';
import { EventService } from 'src/app/services/event/event.service';

@Component({
    selector: 'app-verify',
    templateUrl: './verify.page.html',
    styleUrls: ['./verify.page.scss'],
    standalone: false
})
export class VerifyPage implements OnInit {
  private eventService = inject(EventService);

  allEvents: AppEvent[] = [];
  upcomingEvents: AppEvent[] = [];
  pastEvents: AppEvent[] = [];
  selectedTab: 'upcoming' | 'past' = 'upcoming';
  loadingEvents = true;

  async ngOnInit() {
    this.allEvents = await this.eventService.getEvents();
    this.splitAndSortEvents();
    this.loadingEvents = false;
  }

  private splitAndSortEvents() {
    const now = Date.now();
    const EVENT_DURATION_MS = 90 * 60 * 1000;

    const getEventEnd = (e: AppEvent): number => {
      if (e.endsAt) return new Date(e.endsAt).getTime();
      const start = e.startsAt ? new Date(e.startsAt) : new Date();
      return start.getTime() + EVENT_DURATION_MS;
    };

    this.upcomingEvents = this.allEvents
      .filter((e) => getEventEnd(e) >= now)
      .sort((a, b) => getEventEnd(a) - getEventEnd(b));

    this.pastEvents = this.allEvents
      .filter((e) => getEventEnd(e) < now)
      .sort((a, b) => getEventEnd(b) - getEventEnd(a));
  }
}
