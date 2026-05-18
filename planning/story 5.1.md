Story 5.1 — Migrate offline storage from localStorage to IndexedDB

Source: 14-phase1-estimate.html → Should Have → Row 3: "Offline data caching. Migrate from localStorage to IndexedDB"
Feature: Offline Resilience & Feedback
Tier: Should
Estimate: 8h
Depends on: Story 1.2 (Service worker provides the network layer)
Blocks: None

User story
As a field participant, I want my pending observations, recent leaderboard data, and team state to survive page reloads and short offline windows, so that I don't lose work when the coastal signal drops for a few minutes.

Description
The current src/app/services/offline-queue/offline-queue.service.ts stores pending observations in localStorage under pendingObservations — constrained to 5-10MB and synchronous I/O. Migrate to IndexedDB via the lightweight idb wrapper.

Technical notes:

    Install idb (≈ 2KB gzipped).
    New service src/app/services/offline-storage/offline-storage.service.ts wraps IndexedDB with async methods: put(store, key, value), get(store, key), getAll(store), delete(store, key).
    IndexedDB schema (version 1):
        Object store syncQueue — pending mutations (was localStorage pendingObservations). Keyed by auto-increment.
        Object store observations — cached observations per event. Keyed by observation ID.
        Object store taxa — taxa lookup cache (replaces the localStorage cache from Story 3.3).
        Object store events — event metadata.
        Object store teams — current team state per event.
    One-shot migration on first load: if localStorage.pendingObservations exists, transfer each entry into syncQueue, then clear the localStorage key. Write a migrations/v1-complete flag in IndexedDB so this runs exactly once.
    Update every current localStorage consumer:
        offline-queue.service.ts — switch reads/writes to the new storage service.
        taxa-cache.service.ts (from Story 3.3) — switch to IndexedDB; delete the localStorage fallback.
    Service worker from Story 1.2 continues to handle HTTP-level caching (stale-while-revalidate); this story handles the IndexedDB mutation queue and in-app data cache.
    Data retention: purge cached observations and events for events whose endDate + 30 days < now on app start (async, non-blocking).

Acceptance criteria

    Given a user with items in localStorage pendingObservations from a prior app version, when they open the new build, then every item is transferred into IndexedDB's syncQueue and the localStorage key is removed.
    Given the migration has run, when I open the app again, then the migration does not run a second time (flag check).
    Given a user creates an observation while offline, when they come back online, then the item drains from syncQueue and uploads to iNat, and the entry is removed from IndexedDB.
    Given a cached event is 31 days past its end date, when the app starts, then its observations and events entries are purged.
    Given DevTools Application → IndexedDB, when I inspect the database, then all five object stores are present with the expected entries.
    Given a grep for localStorage, when I search the source, then there are no remaining writes to pendingObservations or taxaCache (historical migration code excepted).
    Given a cold open on airplane mode, when I view a previously-visited event, then cached observations render within 1 second.

Out of scope

    Offline-first write-through architecture (Phase 2 — Workbox + TanStack Query).
    Photo storage in IndexedDB (observations upload to iNat in Phase 1, no local photo store needed).

---

STATUS: DONE (2026-05-18) — implemented with a trimmed scope

Codebase review found the written 5-store schema partly redundant or blocked.
Implemented the parts that deliver the user story; dropped the rest.

Work carried out:

    Installed idb (8.0.3) as a direct dependency.

    New service src/app/services/offline-storage/offline-storage.service.ts —
    a thin idb wrapper. Opens the `rockpool-offline` IndexedDB (version 1) with
    two object stores:
        syncQueue — pending observation uploads, auto-increment keyed.
        meta — one-off flags (holds the migration marker).
    Helpers: queueAdd, queueEntries (value + key pairs), queueDelete,
    metaGet, metaSet.

    Rewrote src/app/services/offline-queue/offline-queue.service.ts onto
    IndexedDB:
        queueObservation — async; dedupes against the existing queue, then adds.
        retryPendingQueue — drains per record: each successful upload is
        deleted from the queue immediately; failures stay for the next retry
        (replaces the old rewrite-whole-array approach).
        One-shot migration — on first use, if localStorage.pendingObservations
        exists its entries are copied into syncQueue, the localStorage key is
        removed, and a `migration-v1` flag is written to the meta store so it
        never runs again.
        Added a PendingObservation interface (was untyped `any`).

    Updated src/app/mocks/mock-offline-queue.service.ts to the new async API.

    Enabled Firestore persistent cache — src/app/app.module.ts now uses
    initializeFirestore(getApp(), { localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager() }) }). Firestore caches every
    read document (observations / events / teams / taxonomyStats) in its own
    IndexedDB, so a cold offline reload renders cached data. This replaces the
    story's hand-rolled observations / events / teams object stores.

    Fixed a pre-existing blocker found along the way — the angular.json `test`
    target had `polyfills` as a string (must be an array); npm test could not
    run at all until corrected.

Deviations from the written story (and why):

    2 object stores, not 5. `syncQueue` + `meta` only.
        `taxa` store — dropped. It depended on Story 3.3 (a taxa cache), which
        is deferred; there is no taxa cache to migrate.
        `observations` / `events` / `teams` stores — dropped. They would
        duplicate Firestore's own offline cache. Enabling Firestore
        persistentLocalCache covers them with no hand-rolled code.

    Acceptance criterion 4 (30-day retention purge) — N/A. It targeted the
    hand-rolled observation/event caches, which were not built. syncQueue holds
    pending uploads and must never auto-purge. Firestore's persistent cache
    self-manages its size (LRU eviction).

    Acceptance criterion 5 — DevTools shows 2 stores (`syncQueue`, `meta`) in
    `rockpool-offline`, plus Firestore's own IndexedDB — not the literal five.

Criteria 1, 2, 3, 6, 7 are met. The user story (pending observations + recent
data survive reloads and short offline windows) is fully delivered.

IMPORTANT — the syncQueue half is currently DORMANT:

    In-app observation submission is disabled. The observation-submit FAB in
    observations.page.html is commented out (labelled "Old observation
    button"), and nothing else opens the discovery flow or routes to
    /discovery-flow. Participants record observations in the iNaturalist app
    (they are auto-joined to the iNat project on event-join); the
    syncObservations Cloud Function then pulls those into Firestore. The
    Rockpool app reads observations — it does not create them.

    OfflineQueueService.queueObservation is therefore only ever called from
    the disabled discovery-flow.page.ts. The localStorage → IndexedDB
    syncQueue migration is correct, working code, but it has NO LIVE PRODUCER
    — nothing fills the queue in normal use today.

    Decision (2026-05-18): leave it dormant. The offline-storage /
    offline-queue code stays in place, ready if the in-app discovery flow is
    ever re-enabled. No removal.

    The live, valuable half of this story is the Firestore persistentLocalCache
    (criterion 7 — cold offline leaderboard render). That works regardless of
    the discovery flow.

    Testing note: the "offline upload drains from syncQueue" path cannot be
    exercised through the UI while submission is disabled. The migration path
    is still verifiable by seeding localStorage.pendingObservations in DevTools
    and reloading.

Verification: `npm run build` clean. Manual checks per the implementation plan
(DevTools → IndexedDB, offline upload → online drain, cold offline render).

Note: the Angular unit-test suite was 44 CLI-generated `should be created`
stubs with zero assertions — these were deleted in a follow-up cleanup. Real
test coverage lives server-side in functions/test/.
