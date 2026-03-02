import { Component } from '@angular/core';
import { AuthService } from './services/auth/auth.service';
import { PushService } from './services/push/push.service';
import { OfflineQueueService } from './services/offline-queue/offline-queue.service';
import { App } from '@capacitor/app';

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
    
    App.addListener('appStateChange', (isActive) => {
      if (isActive) this.offlineQueueService.retryPendingQueue();
    })
  }
}
