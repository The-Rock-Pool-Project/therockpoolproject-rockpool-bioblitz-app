import { inject, Injectable } from '@angular/core';
import { arrayUnion, collection, doc, docData, Firestore, getDoc, getDocs, query, setDoc, updateDoc, where } from '@angular/fire/firestore';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { BehaviorSubject, Subscription } from 'rxjs';
import { FbEvent } from 'src/app/models/event';
import { AppEvent } from 'src/app/models/event-domain';
import { UserData } from 'src/app/models/user';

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

    const cutoff = new Date('2025-04-30');
    const filtered = rawEvents.filter((event) => new Date(event.startsAt) > cutoff);

    this.events = filtered.sort(
      (a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()
    );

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
    return this.currentEvent?.startsAt ? new Date(this.currentEvent.startsAt) : undefined;
  }

  public get endTime(): Date | undefined {
    // Prefer iNat-sourced d2 when present; fall back to fixed 90-min window
    // for events that only carry a start time.
    if (this.currentEvent?.endsAt) {
      return new Date(this.currentEvent.endsAt);
    }
    if (this.startTime) {
      const duration = 90 * 60 * 1000;
      return new Date(this.startTime.getTime() + duration);
    }
    return undefined;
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
      // Skip when already a member: arrayUnion would be a no-op and
      // firestore.rules require an exact append, so a no-op write is denied.
      const data = e.data() as FbEvent;
      if (data.members?.includes(userData.email)) return;
      // `date` is intentionally omitted: firestore.rules enforces
      // `unchanged('date')` and existing Webflow-era docs may carry a date
      // string that differs from the iNat-derived `startsAt` for the same
      // event. The doc keeps its original date; we only append membership.
      await updateDoc(ref, {
        members: arrayUnion(userData.email),
        inatIds: arrayUnion(userData.inat_user_id),
      });
    } else {
      await setDoc(ref, {
        date: event.startsAt,
        members: [userData.email],
        inatIds: [userData.inat_user_id],
      });
    }
    this.fireJoinConfirmation(event).catch((err) =>
      console.warn('Join confirmation email failed', err)
    );
  }

  private async fireJoinConfirmation(event: AppEvent) {
    const fn = httpsCallable(this.functions, 'onEventJoin');
    await fn({
      eventSlug: event.slug,
      eventName: event.title,
      eventDate: this.formatEventDate(event.startsAt),
      eventLocation: event.location ?? '',
      eventDescription: event.description ?? '',
    });
  }

  private formatEventDate(iso: string): string {
    const date = new Date(iso);
    if (isNaN(date.getTime())) return iso;
    const dateStr = date.toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    const timeStr = date.toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    return `${dateStr} at ${timeStr}`;
  }

  public async getFBEvent(slug: string): Promise<FbEvent> {
    const ref = doc(this.firestore, `events/${slug}`);
    return getDoc(ref).then((data) => data.data() as FbEvent);
  }

  public async getJoinedEventSlugs(email: string): Promise<Set<string>> {
    const ref = collection(this.firestore, 'events');
    const q = query(ref, where('members', 'array-contains', email));
    const snap = await getDocs(q);
    return new Set(snap.docs.map((d) => d.id));
  }

  public isUserAMember(email: string, eventId: string) {
    this.memberSub?.unsubscribe();
    this.memberSub = docData(doc(this.firestore, `events/${eventId}`))
      .subscribe((event: any) => {
        if (event) {
          const member = (event as FbEvent).members.some((m) => m == email);
          this.isMember.next(member);
        } else {
          this.isMember.next(false);
        }
      });
    return this.isMember;
  }
}
