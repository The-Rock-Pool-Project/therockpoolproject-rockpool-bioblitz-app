import { Component, OnInit, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { PwaInstallService, PwaInstallState } from 'src/app/services/pwa-install/pwa-install.service';

@Component({
  selector: 'app-pwa-install-banner',
  templateUrl: './pwa-install-banner.component.html',
  styleUrls: ['./pwa-install-banner.component.scss'],
  standalone: false,
})
export class PwaInstallBannerComponent implements OnInit {
  private pwa = inject(PwaInstallService);
  state$: Observable<PwaInstallState> = this.pwa.installState$;

  ngOnInit(): void {
    // Service is initialised once from AppComponent; observable is shared.
  }

  install(): void {
    this.pwa.promptInstall();
  }

  dismiss(): void {
    this.pwa.dismiss();
  }
}
