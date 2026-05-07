import { inject, Injectable } from '@angular/core';
import {
  Firestore,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
} from '@angular/fire/firestore';
import { Member, MemberInput } from 'src/app/models/member';

@Injectable({ providedIn: 'root' })
export class MemberService {
  private firestore: Firestore = inject(Firestore);

  // Per-uid cache of "have we checked, and what was the result". The guard
  // hits this on every protected nav, so caching avoids spamming Firestore.
  private cache = new Map<string, Member | null>();
  private inflight = new Map<string, Promise<Member | null>>();

  async getMemberRecord(uid: string): Promise<Member | null> {
    if (this.cache.has(uid)) return this.cache.get(uid) ?? null;
    const pending = this.inflight.get(uid);
    if (pending) return pending;

    const fetchPromise = (async () => {
      const ref = doc(this.firestore, 'members', uid);
      const snap = await getDoc(ref);
      const data = snap.exists() ? (snap.data() as Member) : null;
      this.cache.set(uid, data);
      this.inflight.delete(uid);
      return data;
    })();
    this.inflight.set(uid, fetchPromise);
    return fetchPromise;
  }

  async hasMemberRecord(uid: string): Promise<boolean> {
    const record = await this.getMemberRecord(uid);
    return record !== null;
  }

  async createMemberRecord(uid: string, input: MemberInput): Promise<void> {
    const ref = doc(this.firestore, 'members', uid);
    const payload: Member = {
      ...input,
      tncsAcceptedAt: serverTimestamp() as unknown as Timestamp,
      createdAt: serverTimestamp() as unknown as Timestamp,
    };
    await setDoc(ref, payload);
    // Cache eagerly so the immediate guard re-check after navigation hits.
    this.cache.set(uid, payload);
  }

  invalidate(uid?: string): void {
    if (uid) {
      this.cache.delete(uid);
      this.inflight.delete(uid);
    } else {
      this.cache.clear();
      this.inflight.clear();
    }
  }
}
