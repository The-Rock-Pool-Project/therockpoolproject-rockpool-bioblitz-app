import { Injectable, inject } from '@angular/core';
import { InatDataService } from '../inat-data/inat-data.service';
import { OfflineStorageService } from '../offline-storage/offline-storage.service';

/** A single queued observation awaiting upload to iNaturalist. */
export interface PendingObservation {
  id?: number;
  image: string;
  match: { id: number; name: string; default_photo?: { medium_url?: string } };
  // Carried through verbatim from the discovery flow; not used on retry.
  category?: unknown;
  lat?: number;
  lng?: number;
  eventId?: string;
  timestamp: string;
  teamId?: string;
  userId: string;
}

/** Meta key marking the one-shot localStorage → IndexedDB migration done. */
const MIGRATION_FLAG = 'migration-v1';
/** Legacy localStorage key the queue used before the IndexedDB migration. */
const LEGACY_KEY = 'pendingObservations';

@Injectable({ providedIn: 'root' })
export class OfflineQueueService {
  private inatDataService = inject(InatDataService);
  private storage = inject(OfflineStorageService);

  // One-shot migration runs once on first use; every queue op awaits it.
  private ready: Promise<void> = this.migrateFromLocalStorage();

  /**
   * Move any pre-IndexedDB `pendingObservations` localStorage entries into the
   * IndexedDB syncQueue. Flag-guarded so it runs exactly once.
   */
  private async migrateFromLocalStorage(): Promise<void> {
    try {
      if (await this.storage.metaGet<boolean>(MIGRATION_FLAG)) return;

      const raw = localStorage.getItem(LEGACY_KEY);
      if (raw) {
        const items = JSON.parse(raw) as PendingObservation[];
        for (const item of items) {
          await this.storage.queueAdd(item);
        }
        localStorage.removeItem(LEGACY_KEY);
      }
      await this.storage.metaSet(MIGRATION_FLAG, true);
    } catch (err) {
      console.error('Offline queue migration failed', err);
    }
  }

  async imageToDataURL(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  /** Add an observation to the offline queue, skipping exact duplicates. */
  async queueObservation(obs: PendingObservation): Promise<void> {
    await this.ready;
    const entries = await this.storage.queueEntries<PendingObservation>();
    const duplicate = entries.some(({ value }) =>
      value.timestamp === obs.timestamp &&
      value.eventId === obs.eventId &&
      value.image === obs.image &&
      value.id === obs.id
    );
    if (!duplicate) {
      await this.storage.queueAdd(obs);
    }
  }

  /**
   * Attempt to upload every queued observation. Each success is removed from
   * the queue immediately; failures are left in place for the next retry.
   */
  async retryPendingQueue(): Promise<void> {
    await this.ready;
    const entries = await this.storage.queueEntries<PendingObservation>();
    if (!entries.length) return;

    for (const { key, value: obs } of entries) {
      try {
        let observation;
        if (!obs.id) {
          observation = await this.inatDataService.uploadObservation(
            obs.match.name,
            obs.match.id,
            obs.lat,
            obs.lng,
            new Date(obs.timestamp)
          );
        } else {
          observation = await this.inatDataService.getObservation(obs.id);
        }

        const blob = await (await fetch(obs.image)).blob();
        await this.inatDataService.uploadImage(observation.id, blob);

        await this.inatDataService.saveObservationToFirebase(
          obs.userId,
          observation,
          obs.eventId ?? '',
          obs.teamId,
          obs.match.default_photo?.medium_url,
          new Date(obs.timestamp)
        );

        await this.storage.queueDelete(key);
      } catch (e) {
        // Leave this entry in the queue; it will be retried next time.
      }
    }
  }
}
