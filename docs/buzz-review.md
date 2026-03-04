# Rockpool Bioblitz App - Project Review

This is an **Ionic 8 / Angular 18** companion app for Rockpool Project's citizen science Bioblitz events. It integrates with iNaturalist for observation data, uses Firebase for auth/database/hosting, and Capacitor for native device features. The architecture is solid — modular services, offline queue, proper route guards — but there are notable issues to address.

---

## Critical Security Issues

**1. Firestore rules are overly permissive** (`firestore.rules`)
- Any authenticated user can **write to ANY team** — no ownership/membership check
- Any authenticated user can **write to ANY event** — should be read-only for end users
- Observations have no write restriction beyond being logged in

**2. Cloud Function auth checks are disabled** (`functions/src/token.ts`)
- The auth check on `getINatToken` and `createCustomToken` is **commented out** — unauthenticated users can request tokens

**3. `getCurrentUserUid()` can return `undefined` cast as `string`** (`src/app/services/auth/auth.service.ts:62`)
- Uses `user?.uid as string` — if `currentUser` is null (e.g. during init), `"undefined"` could be written to Firestore documents

**4. Token refresh has no retry limit** (`src/app/services/inat-data/inat-data.service.ts:100-106`)
- On 401, it calls `refetchAPIToken()` then retries the same call — infinite recursion if the refresh keeps failing

**5. User ID read from localStorage** (`src/app/components/score-row/score-row.component.ts:17`)
- Client-spoofable; should come from `AuthService`

---

## Code Quality Issues

| Issue | Scope |
|-------|-------|
| **49 uses of `any` type** | Services, functions, components |
| **67 `console.log` statements** | Throughout app and functions |
| **Memory leaks** — `onSnapshot` listeners never unsubscribed | `event.service.ts:124-132` |
| **Fragile date parsing** via regex split on non-digits | `discovery-flow.page.ts:432` |
| **Scoring logic duplicated in 3 places** | `scoring.utils.ts`, `syncObservations.ts`, `inat-data.service.ts` |
| **Hardcoded 90-minute event duration** | `event.service.ts:83`, `syncObservations.ts:10` |
| **Hardcoded Webflow collection ID** | `syncObservations.ts:80`, `events.ts:13` |
| **Hardcoded date cutoff** with stale TODO comment | `event.service.ts:27` |

---

## Testing Quality: Weak

- Most tests are **empty shells** — just `expect(component).toBeTruthy()`
- **No tests** for critical services: `inat-data.service`, `offline-queue.service`, scoring utils
- **No Cloud Function tests** at all (including `syncObservations` — the most complex logic)
- No error scenario or edge case coverage

---

## Architecture Observations

### Good practices
- Clean modular structure with shared component modules
- Firebase batch writes for bulk observation sync
- Offline queue service for resilience
- Comprehensive Firestore indexes
- Route guards for auth and team membership
- Environment-based configuration for dev/staging/prod

### Concerns
- Full sync approach in `syncObservations` (fetches ALL observations every minute) — works but expensive at scale
- EXIF validation silently falls back to `return true` on error
- Functions use TypeScript 4.9 while the app uses 5.4
- `exifreader` is a heavy dependency for the use case

---

## Recommended Priority

### Fix before production
1. Tighten Firestore security rules (team/event write restrictions)
2. Uncomment auth checks in Cloud Functions
3. Fix `getCurrentUserUid()` null handling
4. Add retry limit to token refresh
5. Clean up unsubscribed snapshot listeners

### Next sprint
1. Replace `any` types with proper interfaces
2. Add meaningful tests for services and scoring
3. Consolidate scoring logic into one source of truth
4. Move hardcoded values (duration, cutoff date, collection IDs) to config
5. Strip or route console.log through a logger service

---

The project has a strong foundation and smart design choices (especially the offline queue and iNat integration). The main risks are around the security rules and auth enforcement — those should be addressed before any public deployment.
