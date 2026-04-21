import { Component } from '@angular/core';
import { AuthService } from './services/auth/auth.service';
import { OfflineQueueService } from './services/offline-queue/offline-queue.service';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  styleUrls: ['app.component.scss']
})
export class AppComponent {
  constructor(
    private authService: AuthService,
    private offlineQueueService: OfflineQueueService,
  ) {
    this.authService.init();

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.offlineQueueService.retryPendingQueue();
      }
    });
    window.addEventListener('online', () => this.offlineQueueService.retryPendingQueue());
  }
}
