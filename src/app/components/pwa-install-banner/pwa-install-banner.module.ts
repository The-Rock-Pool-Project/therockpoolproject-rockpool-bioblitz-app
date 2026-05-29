import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { PwaInstallBannerComponent } from './pwa-install-banner.component';

@NgModule({
  imports: [CommonModule, IonicModule],
  declarations: [PwaInstallBannerComponent],
  exports: [PwaInstallBannerComponent],
})
export class PwaInstallBannerModule {}
