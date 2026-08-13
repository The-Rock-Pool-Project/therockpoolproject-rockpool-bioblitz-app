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
 * Fade out and remove the boot screen from index.html.
 *
 * Called once the router has settled on its first route — not merely when the
 * module has bootstrapped. Kept here rather than in a component so the screen
 * survives until the app is genuinely ready, and so nothing in the app has to
 * know it exists. Safe to call more than once.
 */
function dismissBootScreen(): void {
  const boot = document.getElementById('boot-screen');
  if (!boot) return;

  // Two frames' grace so the routed view has actually painted underneath
  // before we start fading. One frame only schedules the render; waiting for
  // the second means the fade reveals the app rather than an empty page.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    boot.classList.add('boot-screen--done');
    // Matches the 300ms opacity transition; `once` so a missed
    // transitionend (reduced motion disables it) still tidies up via the
    // timeout below.
    boot.addEventListener('transitionend', () => boot.remove(), { once: true });
    setTimeout(() => boot.remove(), 600);
  }));
}

/**
 * Longest we will ever hold the boot screen.
 *
 * The router should settle long before this. It exists so a hung guard, a
 * dead network or a navigation that never resolves cannot leave the user
 * staring at a splash indefinitely — better a broken-looking app they can
 * reload than a screen that never moves.
 */
const BOOT_SCREEN_TIMEOUT_MS = 8000;

platformBrowserDynamic().bootstrapModule(AppModule)
  .then((moduleRef) => {
    // Waiting on bootstrapModule alone dismisses too early: the module is up,
    // but the first route is lazy-loaded (loadChildren) and its chunk may
    // still be downloading. ion-app paints its own white background in the
    // meantime, so the user saw blue, then a flash of white, then the UI.
    // Hold on until the router has actually settled.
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
    // Leaving a blue screen up forever would hide the failure entirely.
    dismissBootScreen();
    console.log(err);
  });
