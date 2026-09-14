import { platformBrowserDynamic } from '@angular/platform-browser-dynamic';
import { NavigationCancel, NavigationEnd, NavigationError, Router } from '@angular/router';
import { filter, take } from 'rxjs/operators';
import * as Sentry from '@sentry/angular';

import { AppModule } from './app/app.module';
import { environment } from './environments/environment';

if (environment.sentry.dsn) {
  Sentry.init({
    dsn: environment.sentry.dsn,
    environment: environment.name,
    release: environment.sentry.release,
    tracesSampleRate: 0.1,
    beforeSend(event) {
      if (event.user) {
        delete event.user.email;
        delete (event.user as Record<string, unknown>)['login'];
        delete (event.user as Record<string, unknown>)['inat_user_id'];
      }
      if (event.breadcrumbs) {
        for (const b of event.breadcrumbs) {
          if (b.data) {
            delete b.data['email'];
            delete b.data['login'];
            delete b.data['inat_user_id'];
          }
        }
      }
      return event;
    },
  });
}

/**
 * Fade out and remove the boot screen from index.html once the router has
 * settled on its first route. Safe to call more than once.
 */
function dismissBootScreen(): void {
  const boot = document.getElementById('boot-screen');
  if (!boot) return;

  // Wait two frames so the routed view has painted before the fade starts.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    boot.classList.add('boot-screen--done');
    // The timeout covers a missed transitionend (reduced motion disables the
    // 300ms transition).
    boot.addEventListener('transitionend', () => boot.remove(), { once: true });
    setTimeout(() => boot.remove(), 600);
  }));
}

/**
 * Longest we hold the boot screen, so a hung guard or navigation can't leave
 * the splash up forever.
 */
const BOOT_SCREEN_TIMEOUT_MS = 8000;

platformBrowserDynamic().bootstrapModule(AppModule)
  .then((moduleRef) => {
    // bootstrapModule resolves before the lazy-loaded first route has loaded,
    // which flashes ion-app's white background. Wait for the router instead.
    const router = moduleRef.injector.get(Router);

    const settled = router.events.pipe(
      filter((e) =>
        e instanceof NavigationEnd ||
        e instanceof NavigationError ||
        e instanceof NavigationCancel),
      take(1),
    ).subscribe(() => dismissBootScreen());

    setTimeout(() => {
      settled.unsubscribe();
      dismissBootScreen();
    }, BOOT_SCREEN_TIMEOUT_MS);
  })
  .catch(err => {
    // Don't hide the failure behind the splash.
    dismissBootScreen();
    console.log(err);
  });
