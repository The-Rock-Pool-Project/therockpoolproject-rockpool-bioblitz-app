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
  arrayRemove, deleteField, deleteDoc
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

  public async addTeam(name: string, code: string, event: string, creator: string, inatId: number) {
    const teamRef = doc(this.firestore, `teams/${code}`);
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
    const existing = await getDoc(doc(this.firestore, `teams/${code}`));
    if (existing.exists() && existing.data()['eventId'] == event) {
     return existing;
    } else {
      return;
    }
  }

  public async addUserToTeam(uid: string, inatId: number, code: string) {
    const teamDoc = doc(this.firestore, `teams/${code}`);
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
        this.teamSub = docData(doc(this.firestore, `teams/${currentTeamCode}`), { idField: 'code' })
          .subscribe((data: any) => {
            if (data) {
              this.currentTeam.next(data as Team);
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
    return snap.docs.map((doc) => { return Object.assign({ id: doc.id }, doc.data() as Team)   });
  }

  public async userAlreadyInTeam(uid: string, eventId: string): Promise<boolean> {
    const userSnap = await getDoc(doc(this.firestore, `users/${uid}`));
    if (!userSnap.exists()) return false;
    const data: any = userSnap.data();
    return !!data.teams?.[eventId];
  }

  async removeUserFromTeam(uid: string, code: string, eventId: string) {
    const teamRef = doc(this.firestore, `teams/${code}`);
    const userRef = doc(this.firestore, `users/${uid}`);

    const userSnap = await getDoc(userRef);
    const userData: any = userSnap.exists() ? userSnap.data() : null;
    const inatId = userData?.inat_user_id;

    await updateDoc(teamRef, {
      members: arrayRemove(uid),
      inatUsers: inatId ? arrayRemove(inatId) : [],
    });

    await updateDoc(userRef, {
      [`teams.${eventId}`]: deleteField(),
    });
    await deleteDoc(doc(this.firestore, 'userStats', `${eventId}_${uid}`));

    this.teamSub?.unsubscribe();
    this.teamSub = undefined;
    this.currentTeam.next(undefined);
  }

}
