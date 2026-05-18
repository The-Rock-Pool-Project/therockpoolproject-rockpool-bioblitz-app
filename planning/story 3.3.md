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

---

STATUS: DEFERRED — not implemented (2026-05-18)

Codebase review found the story's premise does not match the code.

Findings:

    Acceptance criteria 1 & 2 are based on a wrong assumption. The leaderboard /
    results page (results.page.ts) does NOT call the iNat /v1/taxa endpoint. It
    reads creature names + images from the Firestore `taxonomyStats` collection,
    which the syncObservations Cloud Function populates server-side. The
    leaderboard already fires zero iNat taxa calls — there is nothing to cache
    there.

    "Pre-populate the cache from uk_taxon.json" is not possible as written.
    uk_taxon.json is an ID-only file ({ "fish": [ids], "all": [ids], ... }) — it
    has no taxon names, common names or photos. A renderable taxon cannot be
    built from an ID alone, so the file cannot pre-populate the cache.

    The only live caller of iNat /v1/taxa is the Guide page (guide.page.ts ->
    inatService.getUkTaxa). It fetches the full ~1,547-species curated list,
    ~50 IDs per request (~31 API calls to scroll the whole guide).

    The Guide page is currently disabled — its tab is commented out in
    tabs.page.html, with no other navigation to it.

    searchTaxa (discovery-flow identify) uses live user-typed queries — not
    meaningfully cacheable. getTaxa / getTaxaByIds are unused in the app.

    findProject (event-info join) is called once per join — a 24h cache there
    saves ~one API call per join. Negligible.

    Story 3.1's rate limiter (functions/src/services/inat-client.ts) already
    protects iNat from overload, so the "reduce API calls" goal is largely met.

Decision: deferred. The Guide page is not a current priority (product call,
2026-05-18). A runtime taxa cache would serve only the disabled Guide page.

Recommended fix if revisited (better than the original story):
Do NOT build a runtime cache. Bundle the taxa data at build time. Add a
scripts/build-taxa-dataset.js (mirroring scripts/build-rarity-dataset.js) that
fetches the curated taxa from iNat once and writes a trimmed
src/assets/data/uk_taxon_data.json (id, name, preferred_common_name,
iconic_taxon_name, default_photo.{medium_url, license_code}). The Guide page
then reads it locally — zero runtime iNat calls, instant, offline-capable.
getUkTaxa / getTaxa / getTaxaByIds become removable.

Knock-on: Story 5.1's "migrate taxa-cache.service.ts to IndexedDB" step has no
taxa-cache service to migrate while 3.3 is deferred — drop or revise that step.
