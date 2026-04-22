# Rockpool Project Bioblitz Game app

## Overview

The [Rockpool Project](https://www.therockpoolproject.co.uk) Bioblitz web app is a companion app to Rockpool's Bioblitz events.  These events aim to use citizen science to understand more about UK coastlines and marine biology.  Rockpool's Bioblitz events are gamified, with attendees working in teams to try and find the most and rarest creatures.  This app works as an observation tracker and leaderboard, allowing teams to see their scores and how they compare to others who are competing.

Rockpool works on Bioblitz events in connection with [INaturalist](https://inaturalist.org), an international citizen science directory. Attendees at a Bioblitz submit their observations to INaturalist using the iNat app.  The Bioblitz app then utilises this data for the game.

---

## Development onboarding

### Prerequisites

- **Node 20+**
- **npm** (comes with Node)
- **Ionic CLI** (optional, for `ionic serve`): `npm install -g @ionic/cli`
- **Firebase CLI** (for deployment only): [firebase-tools](https://firebaseopensource.com/projects/firebase/firebase-tools/)

### Stack

- Ionic 8
- Angular 18
- Progressive Web App (PWA)
- Firebase Authentication, Firestore and Functions

### 1. Clone and install

```bash
git clone git@bitbucket.org:elixel/rockpool-app.git
cd rockpool-app
npm install
```
### 2. Set up the environment

This project requires use of the iNat API, iNat Vision API (which is restricted) and a Firebase account, as well as access to Rockpool's website API for event listings.  You must obtain access to these in order to work on this project.  The Webflow requirement only applies if you are not using the existing Rockpool Firebase account.

To run this project you will need environment variables to connect to INat, Firebase and Webflow.  An example env file has been provided for both the main build `(/environments/environment.example.ts)` and functions `(functions/env.example)`.  Some dummy data has been provided for you.  At a minimum you will need to complete:

- Firebase project keys
- INat API key and secret
- Webflow API key from Rockpool (for accessing a list of events unless already using the Rockpool Firebase account)

For a functional version you will also need to ensure your Firebase account has the functions deployed as these are vital in the running of the app.


### 3. Run the app

```bash
npm start
```

Or, with the Ionic CLI: `ionic serve`. The app will open with live reload.

### Next steps and deeper detail

To learn more about the component parts of the Rockpool Biolblitz app review the [Docs](docs.md)


### Other useful commands

| Command | Purpose |
|--------|---------|
| `npm run build` | Production build |
| `npm run watch` | Development build with watch |
| `npm test` | Run unit tests |
| `npm run lint` | Run ESLint |

### Testing with a fake event

The game is time-dependent, so local testing can be easier with a dummy event. In your environment config, set `useFake: true` and configure the `dummyEvent` object (including the blitz start time in 24h format). Use the current date and time so the test event behaves as if it’s running now. **Note:** times are UTC—adjust for BST (e.g. subtract 1 hour) if needed.

### Firestore security rules tests

`firestore.rules` is owner-bound + shape-validated per collection (`userData`, `users`, `observations`, `teams`, `events`, `userStats`, `teamStats`, `taxonomyStats`) with default-deny fallthrough. Cross-doc identity is enforced via `get(/userData/$(auth.uid))` so a client cannot spoof another user's `inat_user_id` or `email`.

The rules test suite lives in `functions/test/firestore-rules.test.ts` and runs against the Firestore emulator using `@firebase/rules-unit-testing`. Coverage includes anonymous access, cross-user writes, shape violations (missing/extra fields), squatting another user's observation, team join/leave append-exact checks, event date immutability, server-only stats collections, and the default-deny match.

Prerequisites:

- **Java 17+** (for the Firestore emulator). On macOS with Homebrew: `brew install openjdk`. The `test:rules` script auto-prepends `$(brew --prefix openjdk)/bin` to `PATH`, so no `brew link` is required.

Run the suite:

```bash
cd functions
npm install        # first time only
npm run test:rules
```

Expected: emulator boots, mocha runs ≥30 tests, all pass, emulator shuts down cleanly. The script uses `tsx` to load the TypeScript test file and points the emulator at the repo-root `firebase.json`.

Add new tests in the same file when you introduce a collection or change access patterns. Deploy rules with `firebase deploy --only firestore:rules --project <alias>`.

### PWA (service worker + manifest)

The app ships as an installable Progressive Web App. The service worker is **enabled in production builds only** (`environment.production`); `npm start` / dev builds run without it so you don't cache stale bundles locally.

Config locations:

| File | Purpose |
|------|---------|
| `src/manifest.webmanifest` | Name, icons (192/512), theme colour, standalone display |
| `ngsw-config.json` | SW asset groups (precache) and data groups (iNat REST caching) |
| `src/assets/icons/icon-{192,512}.png` | Brand icons rendered from `src/assets/logo-color.svg` |
| `src/app/services/sw-update/sw-update.service.ts` | Shows "Refresh to update" toast when a new version is deployed |

Caching strategy (see `ngsw-config.json`):

- **Static assets** (JS/CSS/fonts/icons): prefetch, cache-first.
- **iNat observation REST** (`api.inaturalist.org/v1/observations*`, `/observation_photos*`): `freshness` (network-first, 5s timeout, 1h max-age, 100 entries).
- **iNat taxa REST** (`api.inaturalist.org/v1/taxa*`): `performance` (cache-first, 24h max-age, 200 entries).
- **Firestore reads**: not cached by the SW — the Firestore SDK maintains its own IndexedDB cache.
- **iNat auth endpoints**: deliberately excluded (user-specific, must hit network).

Regenerate icons after logo changes:

```bash
rsvg-convert -w 192 -h 192 src/assets/logo-color.svg -o src/assets/icons/icon-192.png
rsvg-convert -w 512 -h 512 src/assets/logo-color.svg -o src/assets/icons/icon-512.png
```

Test the SW locally against a production build:

```bash
npm run build -- --configuration=production
npx http-server www -p 8080 -c-1
```

Then open `http://localhost:8080` in Chrome → DevTools → **Application** tab → **Service Workers** (confirm `ngsw-worker.js` is activated) and **Manifest** (confirm name/icons/theme).

**Cache-Control headers** for `/ngsw-worker.js`, `/ngsw.json`, and `/index.html` are set to `no-cache` in `firebase.json` so new deploys are picked up immediately; don't remove them.

---

## Deployment

The app uses three Firebase projects:

| Alias | Project |
|-------|---------|
| default | rockpool-challenge-dev |
| staging | rockpool-challenge-staging |
| prod | rockpool-challenge |

The reason for the staging environment in this case is because of the restrictions with the iNat API.  For iNat API keys only one domain can be set, so to work in development it needs to be set to localhost, where as for public access it needs to be set to the Firebase domain etc.

**Deploy hosting (and Firestore rules, etc.):**

1. `firebase login`
2. `npm run firebase:dev` — development (rarely used)
3. `npm run firebase:staging` — staging
4. `npm run firebase:prod` — production

Each command builds the app and deploys to the chosen project. Cloud Functions are deployed from the **functions/** directory (see `functions/package.json` and [docs/functions.md](docs/functions.md)); they can be deployed independently with the Firebase CLI.
