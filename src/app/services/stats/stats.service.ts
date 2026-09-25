import { Injectable } from '@angular/core';
import {
  getFirestore,
  collection,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  doc,
  getDoc,
  collectionData,
  QueryDocumentSnapshot,
  SnapshotOptions,
  DocumentData
} from '@angular/fire/firestore';
import { getAuth } from '@angular/fire/auth';
import { TeamStats, UserStats, CreatureStats } from 'src/app/models/stats.model';
import { map, Observable } from 'rxjs';

@Injectable({
  providedIn: 'root'
})
export class StatsService {
  private db = getFirestore();
  private teamConverter = {
    toFirestore(stat: TeamStats): DocumentData {
      return stat;
    },
    fromFirestore(snapshot: QueryDocumentSnapshot, options: SnapshotOptions): TeamStats {
      const data = snapshot.data(options)!;
      return data as TeamStats;
    } 
  }
  private userConverter = {
    toFirestore(stat: UserStats): DocumentData {
      return stat;
    },
    fromFirestore(snapshot: QueryDocumentSnapshot, options: SnapshotOptions): UserStats {
      const data = snapshot.data(options)!;
      return data as UserStats;
    } 
  }

  getTeamStats(eventId: string): Observable<TeamStats[]> {
    const obs = collectionData(
      query(
        collection(this.db, 'teamStats').withConverter(this.teamConverter),
        where('eventId', '==', eventId),
        orderBy('actualScore', 'desc'),
        orderBy('potentialScore', 'desc')
      )
    );
    return obs;
  }

  getUserStats(eventId: string): Observable<UserStats[]> {
    const obs = collectionData(
      query(
        collection(this.db, 'userStats').withConverter(this.userConverter),
        where('eventId', '==', eventId),
        orderBy('actualScore', 'desc'),
        orderBy('potentialScore', 'desc')
      )
    );
    return obs;
  }

  /** Fetch a subset of users’ stats */
  getStatsForUserIds(userIds: string[], eventId: string): Observable<UserStats[]> {
    const obs = collectionData(
      query(
        collection(this.db, 'userStats').withConverter(this.userConverter),
        where('eventId', '==', eventId),
        where('userId', 'in', userIds),
        orderBy('actualScore', 'desc'),
        orderBy('potentialScore', 'desc')
      )
    );
    return obs;
  }

  async getCreatureStats(eventId: string): Promise<CreatureStats[]> {
    const snap = await getDocs(
      query(
        collection(this.db, 'taxonomyStats'),
        where('eventId', '==', eventId),
        orderBy('score', 'desc')
      )
    );
    return snap.docs.map(d => d.data() as CreatureStats);
  }

  async getCurrentUserId(): Promise<string> {
    const auth = getAuth();
    const user = auth.currentUser;
    if (!user) throw new Error('No authenticated user found');
    return user.uid;
  }

  async getUserData(userId: string): Promise<any> {
    const userDoc = await getDoc(doc(this.db, `users/${userId}`));
    return userDoc.exists() ? userDoc.data() : null;
  }

  /**
   * Every verified point this participant has scored, across all events.
   *
   * `actualScore` is the research-grade figure, which is the basis story 7.3
   * settled on for points everywhere. Summed on the client because there is
   * one row per event the participant recorded at — tens, not thousands.
   *
   * @param {string} userId - the iNat login, which is also the uid
   * @return {Promise<number>} total verified points
   */
  async getTotalVerifiedScore(userId: string): Promise<number> {
    const snap = await getDocs(
      query(collection(this.db, 'userStats'), where('userId', '==', userId))
    );
    return snap.docs.reduce(
      (sum, d) => sum + ((d.data() as UserStats).actualScore ?? 0), 0
    );
  }

  async getBestScoreForUser(userId: string): Promise<number|null> {
    const snap = await getDocs(
      query(
        collection(this.db, 'userStats'),
        where('userId', '==', userId),
        orderBy('actualScore', 'desc'),
        limit(1)
      )
    );
    if (snap.empty) return null;
    return (snap.docs[0].data() as UserStats).actualScore;
  }
}
