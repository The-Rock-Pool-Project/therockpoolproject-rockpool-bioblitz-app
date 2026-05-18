Story 3.3 — Cache iNaturalist taxa and project metadata

Source: 14-phase1-estimate.html → Could Have → Row 1: "iNaturalist data caching. Cache taxa lookups and project metadata to reduce API calls and improve in-event performance"
Feature: Event Participation & Rate Safety
Tier: Could
Estimate: 4h
Depends on: Story 3.1 (runs downstream of the rate-limited client)
Blocks: None

User story
As a field participant, I want taxa names and event metadata to load instantly, so that the leaderboard and taxa search stay responsive even on slow coastal connections.

Description
Add in-memory + localStorage caches for taxa lookups and project metadata. Cache hits avoid iNat API calls entirely; misses fall through to the rate-limited client from Story 3.1. (Migration to IndexedDB happens in Story 5.1.)

Technical notes:

    New service src/app/services/taxa-cache/taxa-cache.service.ts:
        In-memory Map keyed by taxonId.
        localStorage persistence with a taxaCache key, serialised as JSON.
        API: getTaxa(ids: number[]): Observable<Taxon[]> — returns cached items immediately and fetches missing ones via inatService.getTaxa.
        Cache invalidation: TTL 7 days per entry (taxonomy is very stable).
    Extend inatService.findProject(slug) with a 24-hour cache keyed by project slug. Stored in a separate localStorage key projectMetadataCache.
    Pre-populate the taxa cache on app startup with the curated rock-pool species list in src/assets/data/uk_taxon.json (already in the repo) and their matching entries from uk_score.json.
    On cache hits log a breadcrumb to Sentry so we can measure hit rate.

Acceptance criteria

    Given a cold app load, when the app initialises, then the taxa cache is pre-populated from uk_taxon.json and no iNat API call fires for those taxa on first leaderboard render.
    Given the cache is populated, when the leaderboard renders, then DevTools Network tab shows zero requests to api.inaturalist.org/v1/taxa for cached IDs.
    Given a taxon ID not in the cache, when the app asks for it, then the rate-limited iNat client fetches it and the cache entry is stored.
    Given a cached taxon is > 7 days old, when the app requests it, then a refresh call is triggered and the stale value is replaced.
    Given the project metadata cache, when I call findProject twice within 24 hours, then the second call returns from cache with zero network activity.
    Given Sentry breadcrumbs during a simulated event, when I review the log, then cache hit rate is > 90%.

Out of scope

    IndexedDB persistence (Story 5.1).
    Cache warming on a schedule (not needed in Phase 1).
