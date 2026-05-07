import { inject, Injectable } from '@angular/core';
import { Firestore, collection, getDocs, query, where } from '@angular/fire/firestore';
import { Hub } from 'src/app/models/member';

@Injectable({ providedIn: 'root' })
export class HubService {
  private firestore: Firestore = inject(Firestore);
  private cached: Hub[] | null = null;
  private inflight: Promise<Hub[]> | null = null;

  async getHubs(): Promise<Hub[]> {
    if (this.cached) return this.cached;
    if (this.inflight) return this.inflight;

    this.inflight = (async () => {
      const ref = collection(this.firestore, 'hubs');
      const snap = await getDocs(query(ref, where('active', '==', true)));
      const hubs: Hub[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Hub, 'id'>),
      }));
      hubs.sort((a, b) => a.displayOrder - b.displayOrder);
      this.cached = hubs;
      this.inflight = null;
      return hubs;
    })();
    return this.inflight;
  }

  invalidate(): void {
    this.cached = null;
    this.inflight = null;
  }
}
