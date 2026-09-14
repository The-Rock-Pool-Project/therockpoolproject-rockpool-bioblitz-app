import { Component, ElementRef, OnInit, ViewChild, inject } from '@angular/core';
import * as QRCode from 'qrcode';
import * as Sentry from '@sentry/angular';
import { ToastController } from '@ionic/angular';
import { APP_PRODUCTION_URL } from 'src/app/constants/urls.constants';

@Component({
  selector: 'app-share-app',
  templateUrl: './share-app.page.html',
  styleUrls: ['./share-app.page.scss'],
  standalone: false,
})
export class ShareAppPage implements OnInit {
  private toastCtrl = inject(ToastController);

  @ViewChild('qrCanvas', { static: true }) qrCanvas!: ElementRef<HTMLCanvasElement>;

  public readonly appUrl = APP_PRODUCTION_URL;
  /** Shown under the code for anyone who can't scan, so the scheme is dropped. */
  public readonly appUrlDisplay = APP_PRODUCTION_URL.replace(/^https?:\/\//, '').replace(/\/$/, '');

  public failed = false;

  async ngOnInit() {
    try {
      await QRCode.toCanvas(this.qrCanvas.nativeElement, this.appUrl, {
        // Drawn large and scaled down by CSS to stay crisp on high-DPI screens.
        width: 640,
        // Quiet zone readers need to lock on.
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: '#191d2dff', light: '#ffffffff' },
      });

      // qrcode sets inline width/height to 640px, which override the
      // stylesheet and overflow the card. Clear them so CSS sets the size.
      const canvas = this.qrCanvas.nativeElement;
      canvas.style.width = '';
      canvas.style.height = '';
    } catch (err) {
      // Show a message so the card isn't left blank.
      this.failed = true;
      Sentry.addBreadcrumb({ category: 'share-app', message: 'QR render failed', level: 'warning' });
      console.warn('[ShareAppPage] could not render QR code', err);
    }
  }

  public async copyUrl(): Promise<void> {
    let copied = false;
    try {
      await navigator.clipboard.writeText(this.appUrl);
      copied = true;
    } catch {
      copied = false;
    }
    const toast = await this.toastCtrl.create({
      message: copied ? 'Link copied' : 'Could not copy the link',
      duration: 2500,
      position: 'top',
    });
    await toast.present();
  }
}
