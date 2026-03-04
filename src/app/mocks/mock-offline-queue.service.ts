import { Injectable } from '@angular/core';

@Injectable()
export class MockOfflineQueueService {
  getPendingQueue(): any[] {
    return [];
  }

  setPendingQueue(_queue: any[]): void {}

  queueObservation(_obs: any): void {}

  async imageToDataURL(_blob: Blob): Promise<string> {
    return 'data:image/png;base64,mock';
  }

  async retryPendingQueue(): Promise<void> {}
}
