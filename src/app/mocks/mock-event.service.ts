import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { MOCK_EVENT, MOCK_EVENT_SLUG, MOCK_FB_EVENT } from './mock-data';

@Injectable()
export class MockEventService {
  public events: any[] = [MOCK_EVENT];
  public currentEvent: any = MOCK_EVENT;
  public isMember = new BehaviorSubject<boolean>(true);

  public async getEvents(): Promise<any[]> {
    return this.events;
  }

  public async getJoinedEventSlugs(_email: string): Promise<Set<string>> {
    return new Set([MOCK_EVENT_SLUG]);
  }

  public async getEventBySlug(slug: string): Promise<any | undefined> {
    if (slug === MOCK_EVENT_SLUG) {
      this.currentEvent = MOCK_EVENT;
      return MOCK_EVENT;
    }
    return undefined;
  }

  public setCurrentEvent(event: any): void {
    this.currentEvent = event;
  }

  public async getCurrentEvent(slug?: string): Promise<any | undefined> {
    if (!slug || slug === MOCK_EVENT_SLUG) return MOCK_EVENT;
    return undefined;
  }

  public get startTime(): Date | undefined {
    return MOCK_EVENT.startsAt ? new Date(MOCK_EVENT.startsAt) : undefined;
  }

  public get endTime(): Date | undefined {
    if (this.startTime) {
      return new Date(this.startTime.getTime() + 90 * 60 * 1000);
    }
    return undefined;
  }

  public get obsEndTime(): Date | undefined {
    if (this.startTime) {
      const d = new Date(this.startTime);
      d.setDate(d.getDate() + 4);
      d.setHours(0, 0, 0, 0);
      return d;
    }
    return undefined;
  }

  public async addToEvent(_event: any, _userData: any): Promise<void> {}

  public async getFBEvent(_slug: string): Promise<any> {
    return { ...MOCK_FB_EVENT };
  }

  public isUserAMember(_email: string, _eventId: string): BehaviorSubject<boolean> {
    return this.isMember;
  }
}
