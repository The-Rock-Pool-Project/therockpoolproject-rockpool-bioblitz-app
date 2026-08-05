import { inject, Injectable } from '@angular/core';
import { arrayUnion, collection, doc, docData, Firestore, getDoc, getDocs, query, runTransaction, serverTimestamp, where } from '@angular/fire/firestore';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { BehaviorSubject, Subscription } from 'rxjs';
import { FbEvent } from 'src/app/models/event';
import { AppEvent } from 'src/app/models/event-domain';
import { UserData } from 'src/app/models/user';

export interface AttendeeRow {
  uid: string;
  displayName: string;
  teamCode: string | null;
  teamName: string | null;
  childrenCount: number;
  joinedAt: string | null;
}

export interface AttendeesSummary {
  totalAttendees: number;
  totalChildren: number;
  teamCount: number;
}

export interface AttendeesResult {
  attendees: AttendeeRow[];
  summary: AttendeesSummary;
}

@Injectable({
  providedIn: 'root'
})
export class EventService {
  private functions = inject(Functions);

  public events: AppEvent[] = [];
  public currentEvent: AppEvent | null = null;
  private firestore: Firestore = inject(Firestore);
  public isMember: BehaviorSubject<boolean> = new BehaviorSubject<boolean>(false);
  private memberSub?: Subscription;

  public clearEventCache(): void {
    this.events = [];
    this.currentEvent = null;
  }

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
    // Prefer the admin-declared live start; fall back to iNat d1.
    const iso = this.currentEvent?.liveStartsAt ?? this.currentEvent?.startsAt;
    return iso ? new Date(iso) : undefined;
  }

  public get endTime(): Date | undefined {
    // Prefer the admin-declared live end. iNat's d2 spans the whole
    // observation window (live event + verification days), so it is only a
    // fallback. Last resort: a fixed 90-minute window from the start.
    if (this.currentEvent?.liveEndsAt) {
      return new Date(this.currentEvent.liveEndsAt);
    }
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
    // Prefer the admin-declared verification deadline.
    if (this.currentEvent?.verifyEndsAt) {
      return new Date(this.currentEvent.verifyEndsAt);
    }
    if (this.startTime) {
      const date = this.startTime.getDate() + 4;
      return new Date(new Date(this.startTime.setDate(date)).setHours(0, 0, 0, 0));
    } else {
      return;
    }
  }

  public async addToEvent(
    event: AppEvent,
    userData: UserData,
    uid: string,
    childrenCount: number
  ) {
    const ref = doc(this.firestore, `events/${event.slug}`);

    // Membership append and the participants entry are written in a single
    // transaction so there is never a partial-write state (e.g. member added
    // but children count missing).
    const alreadyMember = await runTransaction(this.firestore, async (tx) => {
      const snap = await tx.get(ref);
      const participant = {
        email: userData.email,
        childrenCount,
        joinedAt: serverTimestamp(),
      };

      if (snap.exists()) {
        // firestore.rules require BOTH `members` and `inatIds` to grow by
        // exactly one. If either arrayUnion collapses to a no-op the write
        // is denied. Skip when EITHER identifier is already present — the
        // remaining half is data drift (typically an iNat-side email change
        // after a prior join) and needs an out-of-band repair, not another
        // rejected write from the client.
        const data = snap.data() as FbEvent;
        const emailKnown = data.members?.includes(userData.email);
        const inatKnown = data.inatIds?.includes(userData.inat_user_id);
        if (emailKnown || inatKnown) return true;
        // `date` is intentionally omitted: firestore.rules enforces
        // `unchanged('date')` and existing Webflow-era docs may carry a date
        // string that differs from the iNat-derived `startsAt` for the same
        // event. The doc keeps its original date; we only append membership.
        tx.update(ref, {
          members: arrayUnion(userData.email),
          inatIds: arrayUnion(userData.inat_user_id),
          [`participants.${uid}`]: participant,
        });
      } else {
        tx.set(ref, {
          date: event.startsAt,
          members: [userData.email],
          inatIds: [userData.inat_user_id],
          participants: { [uid]: participant },
        });
      }
      return false;
    });

    if (alreadyMember) return;

    // Only fire the "welcome to the event" MailerLite automation if the live
    // event hasn't finished yet. Team joins are allowed through the whole
    // verification window (see event-info.page.ts canJoin), but a
    // confirmation email delivered days after the event ran reads as noise.
    const eventEnd = this.endTime;
    if (!eventEnd || new Date() <= eventEnd) {
      this.fireJoinConfirmation(event).catch((err) =>
        console.warn('Join confirmation email failed', err)
      );
    }
  }

  private async fireJoinConfirmation(event: AppEvent) {
    const fn = httpsCallable(this.functions, 'onEventJoin');
    await fn({
      eventSlug: event.slug,
      eventInatProjectId: event.inatProjectId ?? '',
      eventName: event.title,
      eventLocation: event.location ?? '',
      eventStart: this.formatEventDate(event.startsAt),
      eventFinish: event.endsAt ? this.formatEventDate(event.endsAt) : '',
      eventDescription: event.description ?? '',
      eventHub: event.hub ?? '',
      eventPlaceId: event.placeId,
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

  public async getEventAttendees(eventSlug: string): Promise<AttendeesResult> {
    const fn = httpsCallable<{ eventSlug: string }, AttendeesResult>(
      this.functions,
      'getEventAttendees',
    );
    const res = await fn({ eventSlug });
    return res.data;
  }

  public isUserAMember(email: string, eventId: string) {
    this.memberSub?.unsubscribe();
    this.memberSub = docData(doc(this.firestore, `events/${eventId}`))
      .subscribe((event: any) => {
        if (event) {
          // `members` can be absent on an events/{slug} doc (e.g. created by
          // a non-membership writer), so guard before calling `.some`.
          const member = (event as FbEvent).members?.some((m) => m == email) ?? false;
          this.isMember.next(member);
        } else {
          this.isMember.next(false);
        }
      });
    return this.isMember;
  }
}
