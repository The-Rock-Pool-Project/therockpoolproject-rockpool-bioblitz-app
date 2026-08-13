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

  /** Shown beneath the code so it can be typed by anyone who can't scan. */
  public readonly appUrl = APP_PRODUCTION_URL;
  /** Without the scheme — it is read, not clicked. */
  public readonly appUrlDisplay = APP_PRODUCTION_URL.replace(/^https?:\/\//, '').replace(/\/$/, '');

  public failed = false;

  async ngOnInit() {
    try {
      await QRCode.toCanvas(this.qrCanvas.nativeElement, this.appUrl, {
        // Rendered large and scaled down by CSS so it stays crisp on
        // high-DPI screens, where a 200px canvas would look soft.
        width: 640,
        // The white border readers need to lock on. Kept generous because
        // this is scanned off a phone screen, often at an angle.
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: '#191d2dff', light: '#ffffffff' },
      });

      // qrcode sets style.width/height inline to match the `width` option
      // above. Inline styles beat the stylesheet, so the canvas would render
      // at a fixed 640px and burst out of its card. Clearing them hands
      // display size back to CSS while the 640px backing store stays put —
      // which is the whole point of drawing it oversized.
      const canvas = this.qrCanvas.nativeElement;
      canvas.style.width = '';
      canvas.style.height = '';
    } catch (err) {
      // A code that silently failed to draw would leave people staring at a
      // blank card, so say so and fall back to the printed URL.
      this.failed = true;
      Sentry.addBreadcrumb({ category: 'share-app', message: 'QR render failed', level: 'warning' });
      console.warn('[ShareAppPage] could not render QR code', err);
    }
  }

  /** Copy for anyone who wants to paste the link rather than scan it. */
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
      position: 'bottom',
    });
    await toast.present();
  }
}
