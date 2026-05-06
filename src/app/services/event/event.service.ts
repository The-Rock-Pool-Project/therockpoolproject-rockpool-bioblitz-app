import { inject, Injectable } from '@angular/core';
import { arrayUnion, doc, docData, Firestore, getDoc, setDoc, updateDoc } from '@angular/fire/firestore';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { BehaviorSubject, Subscription } from 'rxjs';
import { FbEvent, WebflowEvent } from 'src/app/models/event';
import { UserData } from 'src/app/models/user';
import { environment } from 'src/environments/environment';

@Injectable({
  providedIn: 'root'
})
export class EventService {
  public events: WebflowEvent[] = [];
  public currentEvent: WebflowEvent | null = null;
  private firestore: Firestore = inject(Firestore);
  public isMember: BehaviorSubject<boolean> = new BehaviorSubject<boolean>(false);
  private memberSub?: Subscription;

  constructor(private functions: Functions) {}

  public async getEvents(): Promise<WebflowEvent[]> {
    if (this.events.length) return this.events;

    const makeCall = httpsCallable(this.functions, 'getEvents');
    const response = await makeCall();
    const rawEvents = (response.data || []) as WebflowEvent[];

    const cutoff = new Date("2025-04-30"); // Will need updating when we go live.
    const filtered = rawEvents.filter(event => {
      const date = new Date(event.fieldData["date---helps-us-only-shows-upcoming-events-we-cant-do-this-using-the-date-and-time-field"]);
      return date > cutoff;
    });

    this.events = filtered.sort((a, b) => {
      const aDate = new Date(a.fieldData["date---helps-us-only-shows-upcoming-events-we-cant-do-this-using-the-date-and-time-field"]);
      const bDate = new Date(b.fieldData["date---helps-us-only-shows-upcoming-events-we-cant-do-this-using-the-date-and-time-field"]);
      return aDate.getTime() - bDate.getTime();
    });

    if (environment.isFake) {
      // @ts-ignore
      this.events.push(environment.dummyEvent);
    }

    return this.events;
  }

  public async getEventBySlug(slug: string): Promise<WebflowEvent | undefined> {
    if (!this.events.length) await this.getEvents();
    const found = this.events.find(event => event.fieldData.slug === slug);
    if (found) this.currentEvent = found;
    return found;
  }

  public setCurrentEvent(event: WebflowEvent) {
    this.currentEvent = event;
  }

  public async getCurrentEvent(slug?: string): Promise<WebflowEvent | undefined> {
    if (this.currentEvent && (!slug || this.currentEvent.fieldData.slug == slug)) {
    return this.currentEvent;
    } else if (slug) {
      const event = await this.getEventBySlug(slug);
      return event;
    } else {
      return;
    }
  }

  public get startTime(): Date | undefined {
    const iso = environment.isFake
      ? environment.dummyEvent.fieldData['exact-time-the-blitz-game-will-start']
      : this.currentEvent?.fieldData['exact-time-the-blitz-game-will-start'] ||
      this.currentEvent?.fieldData['date---helps-us-only-shows-upcoming-events-we-cant-do-this-using-the-date-and-time-field'];

    if (iso) {
      return new Date(iso);
    }

    return;
  }

  public get endTime(): Date | undefined {
    if (this.startTime) {
      const duration = 90 * 60 * 1000;
      return new Date(this.startTime?.getTime() + duration);
    } else {
      return;
    }
  }

  public get obsEndTime(): Date | undefined {
    if (this.startTime) {
      const date = this.startTime?.getDate() + 4;
      return new Date(new Date(this.startTime?.setDate(date)).setHours(0,0,0,0));
    } else {
      return;
    }
  }

  public async addToEvent(event: WebflowEvent, userData: UserData) {
    const ref = doc(this.firestore, `events/${event.fieldData.slug}`);
    const e = await getDoc(ref);
    if (e.exists()) {
      return updateDoc(ref, {
        date: event.fieldData['date---helps-us-only-shows-upcoming-events-we-cant-do-this-using-the-date-and-time-field'],
        members: arrayUnion(userData.email),
        inatIds: arrayUnion(userData.inat_user_id)
      });
    } else {
      return setDoc(ref, {
        date: event.fieldData['date---helps-us-only-shows-upcoming-events-we-cant-do-this-using-the-date-and-time-field'],
        members: [userData.email],
        inatIds: [userData.inat_user_id]
      });
    }
  }

  public async getFBEvent(slug: string): Promise<FbEvent> {
    const ref = doc(this.firestore, `events/${slug}`);
    return getDoc(ref).then((data) => data.data() as FbEvent);
  }

  public isUserAMember(user: string, eventId: string) {
    this.memberSub?.unsubscribe();
    this.memberSub = docData(doc(this.firestore, `events/${eventId}`))
      .subscribe((event: any) => {
        if (event) {
          const member = (event as FbEvent).members.some((m) => m == user);
          this.isMember.next(member);
        } else {
          this.isMember.next(false);
        }
      });
    return this.isMember;
  }
}
