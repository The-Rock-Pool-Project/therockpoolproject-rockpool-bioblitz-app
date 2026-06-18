import { inject, Injectable } from '@angular/core';
import {
  doc,
  docData,
  Firestore,
  getDoc,
  setDoc,
  arrayUnion,
  updateDoc,
  query,
  collection,
  where,
  getDocs,
  addDoc,
  arrayRemove, deleteField, deleteDoc,
  runTransaction
} from '@angular/fire/firestore';
import { BehaviorSubject, Observable, Subscription } from 'rxjs';
import { Team } from 'src/app/models/team';

@Injectable({
  providedIn: 'root'
})
export class TeamService {

  private firestore: Firestore = inject(Firestore);
  public currentTeam: BehaviorSubject<any> = new BehaviorSubject<any>(undefined);
  private teamSub?: Subscription;

  constructor() { }

  // Team docs are keyed by `${eventId}_${code}` so the 4-digit join code can
  // collide across events without the second event silently overwriting the
  // first event's team doc. All read/write paths build the id through here.
  private teamDocId(eventId: string, code: string): string {
    return `teams/${eventId}_${code}`;
  }

  public async addTeam(name: string, code: string, event: string, creator: string, inatId: number) {
    const teamRef = doc(this.firestore, this.teamDocId(event, code));
    try {
      await setDoc(teamRef, {
        teamName: name.trim(),
        creator: creator,
        members: [creator],
        inatUsers: [inatId],
        createdAt: new Date().toISOString(),
        eventId: event,
        projectId: null
      });
    } catch (err) {
      console.error('[addTeam] teams/{code} write failed', { code, event, creator, inatId, err });
      throw err;
    }
    try {
      return await addDoc(collection(this.firestore, 'teamStats'), {
          teamId: code,
          eventId: event,
          observationCount: 0,
          potentialScore: 0,
          actualScore: 0,
          createdAt: new Date(),
        }
      );
    } catch (err) {
      console.error('[addTeam] teamStats create failed', { code, event, err });
      throw err;
    }
  }

  public async teamExists(code: string, event: string) {
    const existing = await getDoc(doc(this.firestore, this.teamDocId(event, code)));
    return existing.exists() ? existing : undefined;
  }

  public async addUserToTeam(uid: string, inatId: number, code: string, eventId: string) {
    const teamDoc = doc(this.firestore, this.teamDocId(eventId, code));
    // Pre-flight: arrayUnion is a no-op if the value already exists, but the
    // firestore.rules require an exact append (size +1). Skip the write when
    // the user is already a member so we don't trip a permissions error.
    const snap = await getDoc(teamDoc);
    if (snap.exists()) {
      const data: any = snap.data();
      if (Array.isArray(data.members) && data.members.includes(uid)) {
        console.warn('[addUserToTeam] user already in members; skipping arrayUnion', { uid, code });
        return;
      }
    }
    try {
      return await updateDoc(teamDoc, { members: arrayUnion(uid), inatUsers: arrayUnion(inatId) });
    } catch (err) {
      console.error('[addUserToTeam] teams/{code} update failed', { uid, inatId, code, err });
      throw err;
    }
  }

  async loadUserTeam(uid: string, eventId: string) {
      this.teamSub?.unsubscribe();
      this.teamSub = undefined;
      const userSnap = await getDoc(doc(this.firestore, `users/${uid}`));
      if (!userSnap.exists()) {
        this.currentTeam.next(null);
        return this.currentTeam;
      }
      const userData: any = userSnap.data();
      const currentTeamCode = userData.teams?.[eventId || ''];
      if (currentTeamCode) {
        this.teamSub = docData(doc(this.firestore, this.teamDocId(eventId, currentTeamCode)))
          .subscribe((data: any) => {
            if (data) {
              // Doc id is prefixed with eventId for cross-event collision
              // safety; expose the bare 4-digit code as `code` for the UI.
              this.currentTeam.next({ ...data, code: currentTeamCode } as Team);
            } else {
              this.currentTeam.next(null);
            }
          });
      } else {
        this.currentTeam.next(null);
      }
      return this.currentTeam;
    }

  async getTeams(eventId: string): Promise<Team[]> {
    const q = query(collection(this.firestore, 'teams'), where('eventId', '==', eventId));
    const snap = await getDocs(q);
    const prefix = `${eventId}_`;
    return snap.docs.map((d) => {
      const bareCode = d.id.startsWith(prefix) ? d.id.slice(prefix.length) : d.id;
      return Object.assign({ id: bareCode, code: bareCode }, d.data() as Team);
    });
  }

  public async userAlreadyInTeam(uid: string, eventId: string): Promise<boolean> {
    const userSnap = await getDoc(doc(this.firestore, `users/${uid}`));
    if (!userSnap.exists()) return false;
    const data: any = userSnap.data();
    return !!data.teams?.[eventId];
  }

  async removeUserFromTeam(uid: string, code: string, eventId: string) {
    const teamRef = doc(this.firestore, this.teamDocId(eventId, code));
    const userRef = doc(this.firestore, `users/${uid}`);
    // inat_user_id lives on userData/{uid}, not users/{uid}. The Firestore
    // rules for teams.update require an exact arrayRemove (size -1) of both
    // members[uid] and inatUsers[inat_user_id], so we need the live id from
    // the same place the rule reads it from (userDataDoc()).
    const userDataRef = doc(this.firestore, `userData/${uid}`);

    // Team-doc cleanup is best-effort: a failure here (stale code pointing at
    // a non-existent doc, rule denial, etc.) must NOT block clearing the
    // user-side membership pointer below, otherwise the user appears stuck in
    // a team they've already left. The onTeamMembersChanged Cloud Function
    // sweeps any orphan team docs once their members array empties.
    try {
      const userDataSnap = await getDoc(userDataRef);
      const inatId = userDataSnap.exists() ? (userDataSnap.data() as any).inat_user_id : undefined;

      const teamSnap = await getDoc(teamRef);
      if (teamSnap.exists()) {
        const teamData: any = teamSnap.data();
        const inMembers = Array.isArray(teamData.members) && teamData.members.includes(uid);
        const inInat = typeof inatId === 'number' && Array.isArray(teamData.inatUsers) && teamData.inatUsers.includes(inatId);
        if (inMembers && inInat) {
          await updateDoc(teamRef, {
            members: arrayRemove(uid),
            inatUsers: arrayRemove(inatId),
          });
        } else {
          console.warn('[removeUserFromTeam] user not present in team arrays; skipping team update', { uid, inatId, inMembers, inInat });
        }
      }
    } catch (err) {
      console.warn('[removeUserFromTeam] teams/{code} update failed; continuing to clear user-side membership', { uid, code, err });
    }

    try {
      await updateDoc(userRef, {
        [`teams.${eventId}`]: deleteField(),
      });
    } catch (err) {
      console.error('[removeUserFromTeam] users/{uid} update failed', { uid, eventId, err });
      throw err;
    }

    try {
      await deleteDoc(doc(this.firestore, 'userStats', `${eventId}_${uid}`));
    } catch (err) {
      // Non-fatal: stats doc may not exist or may be owned by sync function.
      console.warn('[removeUserFromTeam] userStats delete failed', { uid, eventId, err });
    }

    // Reverse what `EventService.addToEvent` wrote on the event doc — email
    // from `members`, inat id from `inatIds`, and the `participants[uid]`
    // map entry. firestore.rules:163-187 already permit this exact shape
    // (the `removedExactly` branch + `participantsUnchangedOrOwn`). Source
    // email/inatId from userData/{uid} so the rule's `userDataDoc()` check
    // sees identical values. Best-effort: failure here doesn't unwind the
    // team/user cleanup above.
    try {
      const userDataSnap = await getDoc(doc(this.firestore, `userData/${uid}`));
      const email = userDataSnap.exists() ? (userDataSnap.data() as any).email : undefined;
      const inatId = userDataSnap.exists() ? (userDataSnap.data() as any).inat_user_id : undefined;
      const eventRef = doc(this.firestore, `events/${eventId}`);
      await runTransaction(this.firestore, async (tx) => {
        const snap = await tx.get(eventRef);
        if (!snap.exists()) return;
        const data: any = snap.data();
        // Firestore Update's value type accepts FieldValue sentinels
        // (arrayRemove / deleteField). `any` here avoids the TS2345 we'd
        // otherwise hit on tx.update's narrow generic.
        const updates: Record<string, any> = {};
        if (typeof email === 'string' && Array.isArray(data.members) && data.members.includes(email)) {
          updates['members'] = arrayRemove(email);
        }
        if (typeof inatId === 'number' && Array.isArray(data.inatIds) && data.inatIds.includes(inatId)) {
          updates['inatIds'] = arrayRemove(inatId);
        }
        if (data.participants && Object.prototype.hasOwnProperty.call(data.participants, uid)) {
          updates[`participants.${uid}`] = deleteField();
        }
        if (Object.keys(updates).length === 0) return;
        tx.update(eventRef, updates);
      });
    } catch (err) {
      console.warn('[removeUserFromTeam] events/{slug} cleanup failed', { uid, eventId, err });
    }

    this.teamSub?.unsubscribe();
    this.teamSub = undefined;
    this.currentTeam.next(undefined);
  }

}
