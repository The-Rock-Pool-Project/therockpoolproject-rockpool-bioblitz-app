Story 1.2 — PWA manifest and service worker

Source: 14-phase1-estimate.html → Must Have → Row 7: "PWA manifest and service worker. Installability, basic caching for offline coastal use"
Feature: Production Hardening
Tier: Must
Estimate: 4h
Depends on: Story 1.1 (Strip Capacitor)
Blocks: Story 5.1 (IndexedDB migration — relies on SW cache layer)

User story
As a field participant, I want to install the BioBlitz app to my home screen and open it instantly offline, so I can keep recording even when coastal signal drops.

Description
Add @angular/service-worker and configure a web app manifest so the app is installable and survives short signal gaps. Cache strategy per the offline-strategy blueprint: cache-first for static assets, stale-while-revalidate for API reads.

Technical notes:

    Run ng add @angular/pwa as a starting point, then customise ngsw-config.json and src/manifest.webmanifest.
    Manifest: name "Rock Pool BioBlitz", short name "BioBlitz", start URL /, display standalone, theme colour matches brand green, icons at 192×192 and 512×512 (source brand SVG from header logo in existing pack).
    Service worker assetGroups: precache all build output (JS/CSS/fonts/icons) with installMode: prefetch, updateMode: prefetch.
    Service worker dataGroups:
        leaderboard-api — stale-while-revalidate for Firestore reads via onSnapshot (note: Firestore SDK handles its own cache; this is for any REST calls to iNat/api.inaturalist.org).
        taxa-api — cache-first, 24h TTL, max 200 entries.
    Update notification: subscribe to SwUpdate.versionUpdates, show an IonToast with a "Refresh" button when a new version is available (pattern from 04-offline-strategy.html).
    Register the SW in main.ts via provideServiceWorker('ngsw-worker.js', { enabled: environment.production }).

Acceptance criteria

    Given the production build, when I visit the staging URL on Chrome Android, then a "Install app" prompt appears and tapping it adds the app to the launcher with the correct icon and name.
    Given iOS Safari, when I choose "Add to Home Screen", then the app icon, name, and splash colour match the manifest.
    Given the app is open and a new build is deployed, when the SW detects the update, then a toast appears offering "Refresh to update" and tapping it reloads with the new version.
    Given I open the app, put the device in airplane mode, and navigate to an already-viewed event page, then the app shell loads from cache and cached Firestore data renders.
    Given a cold load on a slow 3G throttle, when I open the app a second time, then static assets load from the service-worker cache (DevTools Network shows "(ServiceWorker)").
    Given Lighthouse PWA audit, when I run it against staging, then the PWA score is ≥ 90.

Out of scope

    Offline writes (Story 5.1 handles IndexedDB migration; offline-first writes are Phase 2).
    Background sync for queued observations (Phase 2).


Response:

Core ticket work

  PWA foundation
  - @angular/service-worker ^18.0.0 added to package.json
  - src/manifest.webmanifest — "Rock Pool BioBlitz" / "BioBlitz", theme #2176ff, standalone, 192+512 icons
  - ngsw-config.json — asset groups (prefetch app + lazy assets), data groups:
    - inat-observations: freshness, 1h, 100 entries, 5s timeout (SWR-equivalent)
    - inat-taxa: performance (cache-first), 24h, 200 entries
    - Firestore + iNat auth deliberately excluded
  - src/assets/icons/icon-{192,512}.png — rendered from src/assets/logo-color.svg via rsvg-convert

  Wiring
  - angular.json — serviceWorker: true, ngswConfigPath, manifest.webmanifest in assets
  - src/app/app.module.ts — ServiceWorkerModule.register('ngsw-worker.js', { enabled: environment.production,
  registrationStrategy: 'registerWhenStable:30000' })
  - src/index.html — <link rel="manifest">, <meta name="theme-color">, <link rel="apple-touch-icon">, <meta
  name="apple-mobile-web-app-title">
  - firebase.json — Cache-Control: no-cache headers for /ngsw-worker.js, /ngsw.json, /index.html

  Update toast
  - src/app/services/sw-update/sw-update.service.ts — subscribes to SwUpdate.versionUpdates filtered for
  VERSION_READY, shows IonToast with "Refresh" button calling document.location.reload()
  - Wired into AppComponent constructor

  Additional work done this session

  Env + Firebase
  - Real prod Firebase config (rockpool-challenge project) dropped into src/environments/environment.prod.ts
  - Stray environment.prod.ts at repo root deleted
  - iNat app_id + redirect_uri (https://bioblitz.therockpoolproject.co.uk/auth/success) populated

  RapidAPI rip-out (out-of-scope but user-requested)
  - getSpeciesSuggestions deleted from inat-data.service.ts + mock-inat-data.service.ts
  - Vision interface removed from models/inat.ts
  - rapidapi env block removed from environment.ts, environment.prod.ts, environment.example.ts
  - discovery-flow.page.ts processImage() now sets prompt "Please search for the species by name." — step 3 falls
  back to existing searchTaxa flow
  - UX note: auto-suggestion grid empty until vision replacement lands

  README
  - Added "PWA (service worker + manifest)" section covering config file map, caching strategy, icon regen command,
  local SW test flow, and no-cache header guidance
  - Stack line updated: "Capacitor 7" → "Progressive Web App (PWA)"

  Build + verify

  - npm run build -- --configuration=production passes (2 pre-existing warnings, unrelated)
  - www/ contains ngsw-worker.js, ngsw.json, manifest.webmanifest, brand icons
  - ngsw.json dataGroups include both iNat patterns

  Outstanding

  - Deploy to staging → Chrome Android install prompt, iOS A2HS, Lighthouse ≥ 90
  - Test update toast by deploying v2 over v1
  - Vision API replacement (new ticket) — likely iNat /computervision/score_image
  - Security hardening: restrict Firebase API key by HTTP referrer in GCP Console
