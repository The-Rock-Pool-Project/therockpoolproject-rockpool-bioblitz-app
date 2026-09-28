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

Built 2026-09-25

    The row is live on the achievements page: records, species, rarity
    points, events, hubs. Records and species are fetched from iNaturalist
    for the signed-in participant and link to the matching list; the other
    three are ours and do not link.

    - src/app/services/inat-counts/ — two requests, cached in memory per
      user and period, cleared by pull-to-refresh. MockInatCountsService is
      wired into app.module so `npm start` needs no network.
    - StatsService gained `getTotalVerifiedScore(userId)`: the sum of that
      participant's userStats.actualScore, research grade, consistent with
      story 7.3. Summed on the client because there is one row per event
      they recorded at — tens, not thousands.
    - The old three-figure `.hero__sub` is gone; the page uses app-stat-bar,
      the same component as the hub page.
    - A `hubs` glyph (Heroicons map-pin) was added to the component. The row
      was borrowing the `people` icon for hubs.
    - Six specs on the counts service, with fetch stubbed: the filter set,
      the totals, the year window, a 422, an unreachable iNat, and the cache
      including invalidate(). The client suite is 19 specs now.

    OPEN QUESTION FOR THE CLIENT — two numbers, one word:

        headline:  268 records   (iNaturalist: everything this participant
                                  recorded in the umbrella project)
        Rock Pooler badge: 214 records   (ours: events we have synced)

    Both are correct and they measure different things, but they sit on the
    same screen using the same word. The badges cannot switch to iNat's
    figure — the thresholds were calibrated against our own distribution, and
    a tier can never be revoked, so a figure that moves with iNat's
    re-identifications is the wrong input.

    Cheapest mitigation is wording: label the headline row as iNaturalist's
    count, e.g. "Your records on iNaturalist", and leave the badges to say
    what they count. Not applied — it is Ben's call which number he wants
    people to treat as theirs.

Chips coloured 2026-09-25 — superseded by the full-strength pass below

    The five icon chips were all one pale blue and read as dull. They now
    take a hue each, with the icon in a deeper tone of the same colour — the
    idiom on the guidelines' own app screen (p34), where the circles carry
    the colour rather than a border doing it.

        records   Tidal Blue        ink #1753B3   5.71:1
        species   Ocean Spark       ink #0073AE   4.18:1
        points    Golden Shore      ink #B35C00   3.91:1
        events    Soft Rose Shell   ink #B03A36   4.94:1
        hubs      the header violet ink #3A41C9   5.88:1

    Every pairing clears the 3:1 a non-text graphic needs, measured against
    its own chip rather than against the page.

    Keyed by MEASUREMENT, not position, so reordering the row cannot
    reshuffle the colours.

    The rose chip is tinted at 0.35 where the others sit at 0.14-0.18: Soft
    Rose Shell is pale to start with, and at 0.14 the chip was barely there.

    The violet is the one colour here not among the four named brand hues.
    It is already in the app, in the header circle treatment in global.scss,
    which is why it was chosen over inventing a fifth.

    Unaffected: the blue tone used on the hub page, where the chips stay
    translucent white on the Tidal Blue panel. Verified after the change.

Heading added 2026-09-25

    The achievements row now carries the same "At a glance" head as the hub
    page, with the same "verified records" note on the right when the figures
    came from iNaturalist. Same markup, same sizes, same tokens — the two
    screens announce their figures identically.

Chips at full strength 2026-09-28

    The tinted chips read as desaturated against the brand. They now carry
    the brand colours at full strength, which changes what the icon can be:
    white on the blues, Midnight Tide on the warm colours. That is the same
    rule the guidelines' accessibility page uses (p22 shows white on the
    blues, dark text on Golden Shore and Soft Rose Shell).

    Measured on each chip, all past the 3:1 a non-text graphic needs:

        records   Tidal Blue        white      4.12
        species   Ocean Spark       midnight   6.25
        points    Golden Shore      midnight   9.94
        events    Soft Rose Shell   midnight  10.79
        hubs/     the header violet white      5.30
        people

    Note the chips themselves are low contrast against the page ground
    (Golden Shore 1.59:1, Soft Rose Shell 1.46:1). That is fine here: the
    chip is decoration, and nothing is conveyed by it alone — the icon inside
    it and the label beneath carry the meaning.

    REMOVED with this pass: the component's `blue` tone. It existed for the
    hub page's Tidal Blue panel, which went when the two screens were matched
    up, leaving the variant with no caller.
