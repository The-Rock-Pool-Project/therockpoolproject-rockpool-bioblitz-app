import { Injectable } from '@angular/core';
import { PendingObservation } from '../services/offline-queue/offline-queue.service';

@Injectable()
export class MockOfflineQueueService {
  async imageToDataURL(_blob: Blob): Promise<string> {
    return 'data:image/png;base64,mock';
  }

  async queueObservation(_obs: PendingObservation): Promise<void> {}

  async retryPendingQueue(): Promise<void> {}
}
