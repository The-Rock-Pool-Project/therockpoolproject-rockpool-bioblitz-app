Milestone 3 — Event Participation & Rate Safety

Hours: 14 · Stories: 3 · Demo: A simulated 500-participant event runs without iNaturalist 429 errors; organisers see a children-count tally on each event; taxa lookups are instantaneous after the first load.
Story 3.1 — iNaturalist API rate limiting and adaptive sync

Source: 14-phase1-estimate.html → Must Have → Row 3: "iNaturalist API rate limiting. Throttling, exponential backoff, configurable sync"
Feature: Event Participation & Rate Safety
Tier: Must
Estimate: 8h
Depends on: None
Blocks: Story 3.3 (Caching works downstream of a safe sync)

User story
As a field participant, I want observation sync to keep working at a large event, so that the leaderboard reflects everyone's contributions without dropping records.

Description
The current syncObservations Cloud Function polls every 1 minute with no rate-limit awareness, and inat-data.service.ts only retries on 401. Under iNat's published limits (<60 req/min, <10k req/day, 429 enforcement varies) a big event can silently fall off.

Technical notes:

    Introduce a shared rate-limiter in functions/src/services/inat-client.ts that wraps all iNat HTTP calls:
        Token bucket: 60 requests per minute, refilled continuously.
        On 429: respect Retry-After header if present, otherwise exponential backoff 2^attempt * 1000ms + jitter(0, 1000ms), max 5 attempts.
        On 5xx: same backoff, max 3 attempts.
        Log every request's remaining budget to Cloud Logging (structured log) for post-event analysis.
    Update syncObservations to:
        Adaptive polling: while any event has status === 'active', poll that event every 30 seconds. Idle events poll every 5 minutes. No events active → function exits immediately.
        Cursor pagination: use id_above instead of page-based pagination. Store the last-seen iNat observation ID per event in events/{slug}.lastInatObservationId.
        Use updated_since filter on subsequent calls to fetch only newly-modified observations (reduces payload during long events).
        Consume the X-Deleted-Observations response header: for each ID returned, delete from observations/{id} so removed iNat obs disappear from the leaderboard.
    In src/app/services/inat-data/inat-data.service.ts: wrap all HttpClient calls to api.inaturalist.org in a client-side retry-with-backoff (lighter than the server; 2 retries max) for 429 and 5xx.
    Metrics to log each run: requestCount, remainingBudget, pageCount, observationsFetched, deletedIds.length, duration_ms. Send to Sentry as breadcrumbs.

Acceptance criteria

    Given an active event, when syncObservations runs, then each API call passes through the token bucket and the log shows remainingBudget >= 0 throughout.
    Given iNat returns 429 with Retry-After: 5, when the sync encounters it, then the function waits ≥ 5 seconds before retrying.
    Given no active events, when the scheduled function fires, then it logs "no active events" and exits in < 2 seconds.
    Given an event exceeds 200 observations, when the sync runs, then cursor pagination walks through every page correctly and all observations end up in Firestore (zero lost records vs. a direct iNat query).
    Given an observation is deleted in iNat, when the sync runs, then the corresponding observations/{id} doc is removed from Firestore within one sync cycle.
    Given a load test simulating 500 participants creating observations over 2 hours, when the sync runs continuously, then no 429 errors reach the final attempt (some intermediate 429s acceptable as long as backoff recovers them) and final observation counts match iNat directly.
    Given a client-side iNat call fails with 429, when the retry-with-backoff kicks in, then the call succeeds within 2 retries and the user sees no error toast.

Out of scope

    Full incremental sync via change streams (Phase 2).
    Switching to iNat API v2 / inaturalistjs (Phase 2 Could Have).
