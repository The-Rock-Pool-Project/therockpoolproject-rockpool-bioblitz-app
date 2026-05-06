import { inject, Injectable } from '@angular/core';
import { arrayUnion, doc, docData, Firestore, getDoc, setDoc, updateDoc } from '@angular/fire/firestore';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { BehaviorSubject, Subscription } from 'rxjs';
import { FbEvent, WebflowEvent } from 'src/app/models/event';
import { AppEvent, toAppEvent } from 'src/app/models/event-domain';
// `toAppEvent` retained for the dummy-event injection path (mock data is still
// in WebflowEvent shape until we retire the legacy mock fixtures). The Cloud
// Function now returns AppEvent[] directly — see functions/src/events.ts.
import { UserData } from 'src/app/models/user';
import { environment } from 'src/environments/environment';

@Injectable({
  providedIn: 'root'
})
export class EventService {
  public events: AppEvent[] = [];
  public currentEvent: AppEvent | null = null;
  private firestore: Firestore = inject(Firestore);
  public isMember: BehaviorSubject<boolean> = new BehaviorSubject<boolean>(false);
  private memberSub?: Subscription;

  constructor(private functions: Functions) {}

  public async getEvents(): Promise<AppEvent[]> {
    if (this.events.length) return this.events;

    const makeCall = httpsCallable(this.functions, 'getEvents');
    const response = await makeCall();
    const rawEvents = (response.data || []) as AppEvent[];

    const cutoff = new Date('2025-04-30'); // Will need updating when we go live.
    const filtered = rawEvents.filter((event) => new Date(event.startsAt) > cutoff);

    this.events = filtered.sort(
      (a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()
    );

    if (environment.isFake) {
      this.events.push(toAppEvent(environment.dummyEvent as unknown as WebflowEvent));
    }

    return this.events;
  }

  public async getEventBySlug(slug: string): Promise<AppEvent | undefined> {
    if (!this.events.length) await this.getEvents();
    const found = this.events.find((event) => event.slug === slug);
    if (found) this.currentEvent = found;
    return found;
  }

  public setCurrentEvent(event: AppEvent) {
    this.currentEvent = event;
  }

  public async getCurrentEvent(slug?: string): Promise<AppEvent | undefined> {
    if (this.currentEvent && (!slug || this.currentEvent.slug == slug)) {
      return this.currentEvent;
    } else if (slug) {
      return this.getEventBySlug(slug);
    } else {
      return;
    }
  }

  public get startTime(): Date | undefined {
    const iso = environment.isFake
      ? toAppEvent(environment.dummyEvent as unknown as WebflowEvent).startsAt
      : this.currentEvent?.startsAt;

    return iso ? new Date(iso) : undefined;
  }

  public get endTime(): Date | undefined {
    if (this.startTime) {
      const duration = 90 * 60 * 1000;
      return new Date(this.startTime.getTime() + duration);
    } else {
      return;
    }
  }

  public get obsEndTime(): Date | undefined {
    if (this.startTime) {
      const date = this.startTime.getDate() + 4;
      return new Date(new Date(this.startTime.setDate(date)).setHours(0, 0, 0, 0));
    } else {
      return;
    }
  }

  public async addToEvent(event: AppEvent, userData: UserData) {
    const ref = doc(this.firestore, `events/${event.slug}`);
    const e = await getDoc(ref);
    if (e.exists()) {
      // `date` is intentionally omitted: firestore.rules enforces
      // `unchanged('date')` and existing Webflow-era docs may carry a date
      // string that differs from the iNat-derived `startsAt` for the same
      // event. The doc keeps its original date; we only append membership.
      return updateDoc(ref, {
        members: arrayUnion(userData.email),
        inatIds: arrayUnion(userData.inat_user_id),
      });
    } else {
      return setDoc(ref, {
        date: event.startsAt,
        members: [userData.email],
        inatIds: [userData.inat_user_id],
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
