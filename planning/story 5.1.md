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
