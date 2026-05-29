import { Injectable, NgZone, inject } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

/**
 * Shape of the `beforeinstallprompt` event Chromium fires when the app meets
 * PWA install criteria. Typed here because it's not in lib.dom yet.
 */
interface BeforeInstallPromptEvent extends Event {
  readonly platforms: ReadonlyArray<string>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

export type PwaInstallState = 'native' | 'ios' | null;

const DISMISS_KEY = 'pwa-install-dismissed';
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Tracks PWA installability across browsers.
 *
 * Chromium-based browsers (Chrome / Edge / Brave / Samsung Internet, both
 * desktop and Android) fire `beforeinstallprompt`. We stash the event and
 * surface a `native` state so the UI can offer an in-app Install button that
 * triggers the OS prompt.
 *
 * iOS Safari has no programmatic API for install, so we detect the platform
 * and surface an `ios` state. The UI renders instruction text instead of a
 * button ("Share → Add to Home Screen").
 *
 * Firefox (desktop + Android) and macOS Safari are skipped — they either have
 * no install path or one the browser owns entirely. The service simply leaves
 * the state at `null`.
 *
 * Already-installed instances and users who dismissed the prompt within the
 * last 7 days never see anything.
 */
@Injectable({ providedIn: 'root' })
export class PwaInstallService {
  private zone = inject(NgZone);
  private deferred: BeforeInstallPromptEvent | null = null;
  private state$ = new BehaviorSubject<PwaInstallState>(null);

  get installState$(): Observable<PwaInstallState> {
    return this.state$.asObservable();
  }

  init(): void {
    if (this.isStandalone() || this.dismissedRecently()) return;

    window.addEventListener('beforeinstallprompt', (ev) => {
      ev.preventDefault();
      this.deferred = ev as BeforeInstallPromptEvent;
      this.zone.run(() => this.state$.next('native'));
    });

    window.addEventListener('appinstalled', () => {
      this.deferred = null;
      this.zone.run(() => this.state$.next(null));
    });

    if (this.isIos()) {
      this.state$.next('ios');
    }
  }

  async promptInstall(): Promise<'accepted' | 'dismissed' | null> {
    if (!this.deferred) return null;
    await this.deferred.prompt();
    const choice = await this.deferred.userChoice;
    this.deferred = null;
    this.state$.next(null);
    if (choice.outcome === 'dismissed') this.persistDismiss();
    return choice.outcome;
  }

  dismiss(): void {
    this.persistDismiss();
    this.state$.next(null);
  }

  private isStandalone(): boolean {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true
    );
  }

  private isIos(): boolean {
    const ua = window.navigator.userAgent;
    const isIosDevice = /iPad|iPhone|iPod/.test(ua);
    const isMacWithTouch =
      /Macintosh/.test(ua) && 'ontouchend' in document; // iPad on iPadOS 13+
    const isSafariFamily = !/CriOS|FxiOS|EdgiOS/.test(ua); // exclude Chrome/Firefox/Edge for iOS
    return (isIosDevice || isMacWithTouch) && isSafariFamily;
  }

  private dismissedRecently(): boolean {
    try {
      const ts = Number(window.localStorage.getItem(DISMISS_KEY) || 0);
      if (!ts) return false;
      return Date.now() - ts < DISMISS_TTL_MS;
    } catch {
      return false;
    }
  }

  private persistDismiss(): void {
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // localStorage unavailable (private mode etc) — fall through.
    }
  }
}
