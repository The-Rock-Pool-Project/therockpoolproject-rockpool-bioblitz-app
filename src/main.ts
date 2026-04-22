import { platformBrowserDynamic } from '@angular/platform-browser-dynamic';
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

platformBrowserDynamic().bootstrapModule(AppModule)
  .catch(err => console.log(err));
