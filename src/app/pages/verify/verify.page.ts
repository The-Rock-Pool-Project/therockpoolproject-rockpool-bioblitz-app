import { Component, OnInit } from '@angular/core';
import { WebflowEvent } from 'src/app/models/event';
import { EventService } from 'src/app/services/event/event.service';

@Component({
  selector: 'app-verify',
  templateUrl: './verify.page.html',
  styleUrls: ['./verify.page.scss'],
})
export class VerifyPage implements OnInit {
  allEvents: WebflowEvent[] = [];
  upcomingEvents: WebflowEvent[] = [];
  pastEvents: WebflowEvent[] = [];
  selectedTab: 'upcoming' | 'past' = 'upcoming';
  loadingEvents = true;

  constructor(private eventService: EventService) {}

  async ngOnInit() {
    this.allEvents = await this.eventService.getEvents();
    this.splitAndSortEvents();
    this.loadingEvents = false;
  }

  private splitAndSortEvents() {
    const now = Date.now();
    const key = 'exact-time-the-blitz-game-will-start';
    const EVENT_DURATION_MS = 90 * 60 * 1000;

    const getEventEnd = (e: WebflowEvent): number => {
      const startRaw = (e.fieldData as any)[key];
      const start = startRaw ? new Date(startRaw) : new Date();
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
