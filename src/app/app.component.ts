import { Component, inject } from '@angular/core';
import { AuthService } from './services/auth/auth.service';
import { OfflineQueueService } from './services/offline-queue/offline-queue.service';
import { SwUpdateService } from './services/sw-update/sw-update.service';
import { PwaInstallService } from './services/pwa-install/pwa-install.service';
import { RarityDatasetService } from './services/rarity-dataset/rarity-dataset.service';

@Component({
    selector: 'app-root',
    templateUrl: 'app.component.html',
    styleUrls: ['app.component.scss'],
    standalone: false
})
export class AppComponent {
  private authService = inject(AuthService);
  private offlineQueueService = inject(OfflineQueueService);
  private swUpdateService = inject(SwUpdateService);
  private pwaInstallService = inject(PwaInstallService);
  private rarityDataset = inject(RarityDatasetService);

  constructor() {
    this.authService.init();
    this.swUpdateService.init();
    this.pwaInstallService.init();
    // Preload rarity dataset so per-observation cards can render the same
    // 1-100 points the league-table aggregation uses. Fire-and-forget; the
    // sync `pointsForTaxon` falls back to 0 until the fetch resolves.
    this.rarityDataset.load().catch((err) => console.warn('rarity dataset preload failed', err));

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.offlineQueueService.retryPendingQueue();
      }
    });
    window.addEventListener('online', () => this.offlineQueueService.retryPendingQueue());
  }
}
