Story 8.2 — Personal at-a-glance on Achievements

Source: Call with Ben Holt, 2026-09-24
(docs/transcripts/Call with Ben Holt.vtt). Decisions taken 2026-09-24.
Feature: Hubs & Gamification
Tier: Should — the second screen on Ben's graphic
Estimate: 4-6h
Depends on: Story 7.3 (the stat-bar component and the research-grade basis)
Blocks: None

User story
As a participant, I want my own headline figures at the top of my
achievements, and to tap one to see those records on iNaturalist, so the
badges sit on numbers I can check.

Description
The same five-figure row as the hub page, for the signed-in user: records,
species, rarity points, events, hubs. Records and species are fetched from
iNaturalist filtered by the user, so they match the list that opens when
tapped. Points, events and hubs come from what we already store.

Decided 2026-09-24:

    1. FETCHED LIVE IN THE BROWSER, not cached server-side. These figures
       belong to one person and are read by that person, so there is no
       fan-out to amortise: it is two API calls for the one user looking at
       their own screen. iNat sends Access-Control-Allow-Origin: *, verified
       2026-09-24. Caching them instead would mean a per-user write path and
       a refresh schedule for a row only its owner ever sees.

       This is the opposite call to story 7.3, and deliberately so: hub
       figures are one answer shared by everyone, personal figures are one
       answer per person.

    2. THE FIREBASE UID IS THE INAT LOGIN, which is exactly what iNat's
       user_id filter accepts. Verified 2026-09-24: user_id=<login> returns
       the same total as that user's row in the observers endpoint. The
       numeric iNat id is also available (userData/{uid}.inat_user_id) and
       either works, but the login needs no extra read.

    3. AN UNKNOWN LOGIN IS A REAL CASE. iNat returns HTTP 422 for a login it
       does not recognise, which happens when someone renames their iNat
       account after signing up. The row falls back to our own stored
       figures, unlinked, exactly as the hub page does when a hub has no
       fetched block.

Design

    src/app/services/inat-counts/ — a small client service

        countsForUser(login, year?) -> { records, species }

    Two requests: /observations?per_page=0 and
    /observations/species_counts?per_page=1, both with project_id,
    user_id and quality_grade=research, reading total_results. Uses the URL
    helper from story 7.3 so the filter set stays defined once on the client.

    Mocked under environment.isFake like every other service that leaves the
    device (see src/app/mocks/), so `npm start` needs no network.

    Caching: in-memory for the life of the page, cleared by pull-to-refresh,
    following BadgeService.invalidate(). Nothing is written to Firestore.

    src/app/pages/me/

        - The existing .hero__sub row of three plain figures is replaced by
          <app-stat-bar> with five: records, species, rarity points, events,
          hubs.
        - Records and species link to the user's own list on iNaturalist.
          Points, events and hubs do not link — iNat has no equivalent view.
        - Failure of the fetch is not failure of the page: the badges below
          are computed from userBadgeState and must still render.

    RARITY POINTS. userBadgeState holds no points figure today. The per-user
    per-event verified score does exist (userStats.actualScore), so the
    points figure is the sum of that user's userStats rows. Research-grade
    only, consistent with story 7.3.

    YEARS. The hub page has a period segment; this screen does not, so the
    first cut is all-time only. Per-year personal figures would need
    userBadgeState bucketed by year — a separate piece of work, and worth
    doing only if Ben asks for the year tabs on this screen.

Acceptance criteria

    Given a signed-in participant, when the achievements page loads, then the
    row shows their records and species as iNaturalist reports them for the
    umbrella project at research grade.

    Given the records figure is tapped, then iNaturalist opens on a list
    whose total matches it.

    Given iNat is unreachable or returns 422 for the login, then the row
    shows our stored figures without links, and the badge grid still renders.

    Given a pull-to-refresh, then the figures are fetched again.

Tests

    The counts service is tested with a stubbed fetch: a normal response, a
    422, and a network failure. The URL helper is already covered by story
    7.3's tests.

Verification

    Check one real participant's figures against iNaturalist by hand, then
    ng lint, ng build, and the row at 390px wide in all three states: loaded,
    fallback, and loading.
