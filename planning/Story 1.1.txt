Story 1.1 — Strip Capacitor and deploy as pure PWA

Source: 14-phase1-estimate.html → Must Have → Row 1: "Strip Capacitor. Remove native wrapper, deploy as pure PWA"
Feature: Production Hardening
Tier: Must
Estimate: 2h
Depends on: None
Blocks: Story 1.2 (PWA manifest and service worker)

User story
As a product owner, I want the app deployed as a pure Progressive Web App so that we can ship updates without app-store review and simplify the build pipeline.

Description
Remove the Capacitor native wrapper entirely. The current capacitor.config.ts still has placeholder IDs (io.ionic.starter / blank) and was never configured for production. Ionic's web components remain — only the native shell goes.

Technical notes:

    Delete capacitor.config.ts, any android/ or ios/ directories, and all @capacitor/* dependencies from package.json (currently: app, browser, camera, geolocation, haptics, keyboard, network, push-notifications, status-bar).
    Replace Capacitor API calls with web equivalents:
        Camera.pickImages() / Camera.getPhoto() in src/app/pages/discovery-flow/discovery-flow.page.ts → <input type="file" accept="image/*" capture="environment">.
        Browser.open() in src/app/services/inat-auth/inat-auth.service.ts → window.location.href = oauthUrl (OAuth redirect flow).
        App.addListener('appStateChange') in src/app/app.component.ts → document.addEventListener('visibilitychange', ...) plus window online/offline events for the offline-queue retry.
        PushNotifications in src/app/services/push/push.service.ts — scope out in Phase 1 (native-only; web push is a Phase 2 item). Delete the service and its module registration.
    Update build scripts in package.json: remove any cap sync or native build steps; Firebase deploys continue to target the www/ output directory.

Acceptance criteria

    Given a fresh clone, when I run npm install && npm run build, then the build completes with no Capacitor packages in node_modules and no references to @capacitor/* in the source.
    Given the staging deployment, when I open it in mobile Safari or Chrome, then the app loads and all Ionic components render identically to the pre-change build.
    Given the Discovery Flow page, when I tap the photo button on a mobile browser, then the system camera opens via the <input type="file" capture> fallback and the photo uploads to iNat successfully.
    Given iNat OAuth login, when I tap "Sign in with iNaturalist", then the browser redirects to iNat's authorize URL and returns to /auth/success without Capacitor's in-app browser.
    Given the app is backgrounded and resumed, when it comes back to focus, then the offline queue retry fires via visibilitychange (not appStateChange).

Out of scope

    Web push notifications (Phase 2).
    App-store submissions (no longer needed).


Response:

Deleted
  - capacitor.config.ts
  - src/app/services/push/ (service + spec)
  - src/app/pages/onboarding/push/ (dead route consuming PushService)
  - src/app/mocks/mock-push.service.ts

  Replaced
  - Camera.pickImages/getPhoto → hidden <input type="file" capture="environment"> + gallery variant in discovery-flow.page.{ts,html}
  - Browser.open → window.location.href (inat-auth.service.ts), window.open(..., '_blank', 'noopener') (observation-card.component.ts, profile.page.ts)
  - App.addListener('appStateChange') → document.addEventListener('visibilitychange') + window.addEventListener('online') (app.component.ts, taxon.page.ts)

  Cleaned
  - package.json — 10 @capacitor/* deps + @capacitor/cli devDep gone
  - ionic.config.json — "capacitor": {} removed
  - app-routing.module.ts — onboarding/push route removed
  - app.module.ts, mocks/index.ts — PushService/MockPushService wiring removed
  - app.component.ts — dead PushService import removed

  Verified
  - grep @capacitor across src + config: zero matches
  - npm install + npm run build: clean (pre-existing moment/scss warnings unrelated)

  Left for user
  - Manual browser test: Discovery Flow camera + gallery, iNat OAuth redirect, external links in profile/observation-card, offline queue resume on tab refocus.
  - provideMessaging in app.module.ts:55 left intact — Phase 2 web push hook.
