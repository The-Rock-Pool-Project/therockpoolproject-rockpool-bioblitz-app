import { Injectable, inject } from '@angular/core';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { ToastController } from '@ionic/angular';
import { filter } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class SwUpdateService {
  private updates = inject(SwUpdate);
  private toastCtrl = inject(ToastController);


  public init(): void {
    if (!this.updates.isEnabled) return;
    this.updates.versionUpdates
      .pipe(filter((evt): evt is VersionReadyEvent => evt.type === 'VERSION_READY'))
      .subscribe(() => this.promptRefresh());
  }

  private async promptRefresh(): Promise<void> {
    const toast = await this.toastCtrl.create({
      message: 'A new version is available.',
      position: 'top',
      buttons: [
        {
          text: 'Refresh',
          handler: () => document.location.reload(),
        },
      ],
    });
    await toast.present();
  }
}
