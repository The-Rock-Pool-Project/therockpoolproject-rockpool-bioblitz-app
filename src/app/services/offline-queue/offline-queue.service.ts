import { Injectable, inject } from '@angular/core';
import { InatDataService } from '../inat-data/inat-data.service';
import { EventService } from '../event/event.service';

@Injectable({ providedIn: 'root' })
export class OfflineQueueService {
  private inatDataService = inject(InatDataService);
  private eventService = inject(EventService);


  getPendingQueue(): any[] {
    return JSON.parse(localStorage.getItem('pendingObservations') || '[]');
  }

  setPendingQueue(queue: any[]) {
    console.log(queue);
    console.log(JSON.stringify(queue).length);
    localStorage.setItem('pendingObservations', JSON.stringify(queue));
  }

  queueObservation(obs: any) {
    let queue = this.getPendingQueue();
    if (!queue.find(o =>
      o.timestamp === obs.timestamp &&
      o.eventId === obs.eventId &&
      o.image === obs.image &&
      o.id === obs.id
    )) {
      queue.push(obs);
      this.setPendingQueue(queue);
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

  async retryPendingQueue() {
    const queue = this.getPendingQueue();
    if (!queue.length) return;
    const toKeep = [];
    for (const obs of queue) {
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
          obs.eventId,
          obs.teamId,
          obs.match.default_photo?.medium_url,
          new Date(obs.timestamp)
        );
      } catch (e) {
        toKeep.push(obs);
      }
    }
    this.setPendingQueue(toKeep);
  }
}
