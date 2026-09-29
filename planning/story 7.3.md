Story 7.3 — Hub at-a-glance, fetched from iNaturalist

Source: Call with Ben Holt, 2026-09-24
(docs/transcripts/Call with Ben Holt.vtt). Decisions taken 2026-09-24.
Feature: Hubs & Gamification
Tier: Must — Ben named it his top priority on the call
Estimate: 10-13h (see breakdown at the end)
Depends on: Story 7.2 (hub attribution by place)
Blocks: Story 7.4 (needs the hub page to link to), Story 8.2 (needs the
shared stat row component)

User story
As a participant, I want to see my hub's headline figures and tap one to see
the actual records on iNaturalist, so that the app's numbers are a doorway
into the real data rather than a claim I have to take on trust.

Description
The top row of Ben's mock-up: five figures for a hub — records, species,
rarity points, people, events — with records, species and people tapping
through to the same list on iNaturalist.

THE HARD PART: the number must match the link

    Ben's condition, verbatim: "if it says 180 species on the app and then
    they click to iNaturalist and it says three". Our stored figures cannot
    match his links, in three independent ways:

        1. GRADE. We count every record; his link is quality_grade=research.
           Measured on Ovingdean (place 222166) 2026-09-24: 1,680 records all
           grades, 1,196 research grade. A 29% gap.

        2. WHAT A SPECIES IS. We count distinct taxon ids of any rank, so a
           record identified only to genus counts as a species. iNat's species
           view counts leaf taxa. Ovingdean returns 116 there: 113 species,
           2 genus, 1 subfamily.

        3. SCOPE. We total the events ATTRIBUTED to a hub (story 7.2). His
           link totals records whose COORDINATES fall inside the hub's place.
           These differ both ways: a record made at the hub outside any event
           counts on iNat but not for us; an event record made outside the
           place boundary counts for us but not on iNat.

    Rather than compute these three numbers and hope they converge, we FETCH
    them from iNaturalist using the same filters as the link. Agreement then
    holds by construction. It also deletes a whole class of future bug: no
    amount of drift in our rollups can make the figure disagree with what the
    user sees when they tap it.

Decided 2026-09-24:

    1. CACHED SERVER-SIDE, not fetched by the browser. The hub figures are
       the same for every viewer, so fetching per viewer would multiply one
       answer by the number of people looking. A scheduled function fetches
       and stores them; the page reads Firestore as it does today.
       (Personal figures go the other way — see story 8.2.)

    2. RARITY POINTS BECOME RESEARCH-GRADE ONLY. Points sit in the same row
       as three research-grade figures, so they must share the basis.
       `addUserStats` currently takes `actualScore || potentialScore`, which
       silently mixes verified and unverified. Hub point totals will fall by
       roughly a third. Considered and rejected: leaving points alone, which
       would put a figure in the row that exceeds what the records figure
       beside it implies.

    3. THE LINK'S FILTER SET IS DEFINED TWICE, ONCE PER PROJECT. The server
       builds API queries, the client builds website URLs, and the two
       TypeScript projects cannot import each other. Both are tested against
       the same cases so a change to one that is not mirrored in the other
       fails a test rather than shipping a mismatch.

Verified against the live API 2026-09-24 (Ovingdean, place 222166, umbrella
project 220230, quality_grade=research):

    endpoint                            gives      all time   2025   2026
    /observations?per_page=0            records        1196    385    811
    /observations/species_counts        species         116     75    101
    /observations/observers             people           60     31     44

    d1/d2 drive the year tabs on all three endpoints. An unknown place or
    login returns HTTP 422 with a JSON error body.

Design

    SERVER — new file functions/src/hubInatCounts.ts

    Kept out of hubStats.ts, which is 738 lines and owns a different concern:
    attribution and rollups computed from OUR data. This file owns figures
    that come from iNat.

        buildCountQuery({ placeId, year?, userId? }) -> URLSearchParams

    Pure, and the single definition of the filter set on the server. Emits
    project_id, place_id, quality_grade=research, and d1/d2 for a year.

        fetchHubCounts(placeId, year?) -> { records, species, people }

    Three requests, each reading `total_results`. Uses inatFetch from
    services/inat-client.ts for the 60/minute token bucket and the 429/5xx
    retry ladder. NOTE inatFetch RETURNS a failed response rather than
    throwing, so every call checks res.ok. (fetchPlaceNames in events.ts uses
    a raw fetch and bypasses both — do not copy that.)

        refreshHubInatCounts(db) -> summary

    For every hub with an inatPlaceId: fetch all-time plus each year the hub
    has data for, and merge onto hubStats/{hubId}:

        inat: {
          totals: { records, species, people },
          byYear: { '2025': {...}, '2026': {...} },
          fetchedAt: <serverTimestamp>
        }

    merge:true, so it sits beside the attribution-derived totals rather than
    replacing them. Ten hubs over four periods is ~120 requests, about two
    minutes against the token bucket.

    A hub that fails is logged and skipped; one bad place id must not cost
    every other hub its refresh.

        refreshHubInatCountsScheduled — onSchedule, hourly, europe-west2,
        512MiB, 300s.

    Skips any hub whose inat.fetchedAt is under an hour old, mirroring the
    age-gate on eventSyncState.lastSyncAt in syncObservations.ts.

    SERVER — points on one basis

    hubStats.ts `addUserStats`: `acc.score += d.actualScore ?? 0`, replacing
    `actualScore || potentialScore`. Existing expectations in
    functions/test/hubStats.test.ts move with it.

    CLIENT — shared stat row

    New component src/app/components/stat-bar/ (component + module, the
    score-head pattern), because story 8.2 needs the identical row. Takes a
    list of { icon, value, label, href? }. With an href the figure is an
    outbound link (target=_blank rel=noopener); without one it is plain text.

    No shared stat row exists today. The nearest idioms are .hero__sub in
    hubs.page.scss (a quiet flex row) and .stat-bubbles in results.page.scss
    (large overlapping discs); neither fits a five-figure row with links.

    The outbound URL is the WEBSITE, not the API:

        https://www.inaturalist.org/observations
          ?project_id=220230&place_id=<id>&quality_grade=research
          [&view=species]  [&d1=<year>-01-01&d2=<year>-12-31]

    Built by one exported helper in src/app/models/hub-stats.ts.

    CLIENT — the single-hub page

    New page src/app/pages/hub/, routed at `hub/:hubId` in
    app-routing.module.ts as a ROOT route. That is how a page hides the tab
    bar — ion-tabs only draws the bar for routes inside its own outlet;
    `profile` is the existing example. Same guard spread as its neighbours.

        - Header: .header.header--blue.header--condensed.round-box with
          <ion-back-button class="header__back" defaultHref="/home/hubs">,
          as in profile.page.html.
        - Period segment, matching the hubs list.
        - The stat row. Records, species and people come from hubStats.inat
          and link out; points and events are ours and do not link.
        - The existing "most spotted" and "rarest find" highlights, moved
          across from the card markup.

    FALLBACK. A hub whose doc has no `inat` block yet (never fetched, or a
    place id that 422s) shows our computed figures WITHOUT links, and says
    so. Showing a number that disagrees with the link it opens is the one
    outcome this story exists to prevent.

    Hub cards in hubs.page.html gain [routerLink]="['/hub', row.hubId]".
    Ordering, rank and pinning are untouched — that is story 7.4.

    Models and mocks: hub-stats.ts gains the `inat` shape;
    hub-stats.service.ts defaults it like every other field;
    mock-hub-stats.service.ts and MOCK_HUB_STATS gain fixtures so `npm start`
    renders the row and the fallback.

Acceptance criteria

    Given a hub with an inatPlaceId, when the refresh runs, then hubStats
    holds records, species and people for all time and for each year with
    data, each equal to what the iNat API returns for the same filters.

    Given a hub figure on the page, when it is tapped, then iNaturalist opens
    showing a list whose total equals the figure tapped.

    Given a hub whose doc has no inat block, then the page shows the computed
    figures without links and says they are not linked.

    Given one hub's fetch fails, then the other hubs still refresh.

    Given a hub refreshed less than an hour ago, then the scheduled run skips
    it without calling iNat.

    Given the rarity points figure, then it counts research-grade records
    only, on both the hub page and the hub cards.

Tests

    functions/test/hubInatCounts.test.ts, wired into `npm test`:
    buildCountQuery for all-time, a year and a user; the per-hub period
    planner; the age-gate decision. No network in tests — the fetch layer is
    injected.

    The client URL helper is tested against the same cases, so the two
    definitions of the filter set cannot drift apart silently.

Verification

    Number check, which is what Ben will actually do: for two or three real
    hubs compare the stored figures against the live API AND against the URL
    the app links to. They must be identical.

    Full sweep: functions tsc/eslint/npm test (59 tests today), ng lint, ng
    build, and the page at 390px wide including the fallback state.

Estimate breakdown

    hubInatCounts: query builder, fetch, refresh, scheduler     3-4h
    Points to research-grade, with test updates                 0.5h
    stat-bar component and the URL helper                       1.5-2h
    Single-hub page, route, header, period filter               3-4h
    Models, service, mocks, card routerLink                     1h
    Tests                                                       1.5-2h

Built 2026-09-24 — what changed from the spec above

    1. ADDED an admin callable `refreshHubCounts` and a "Refresh iNaturalist
       figures" button on the hubs admin panel. The rollout needs the figures
       on demand — after setting a new hub's place id, or straight after a
       deploy — and the hourly schedule alone would mean waiting up to an
       hour to find out whether a place id is right.

    2. The stat row uses FLEX columns, not the CSS grid the spec implied. An
       auto-fit grid of 66px tracks dropped the fifth figure onto its own row
       at 390px: five tracks plus gaps wanted 338px of a 328px panel.

    3. Value type is 16px, not the 19px first tried. Measured in Chivo:
       "21,400" sets 63.6px at 19px against a 65px cell, and 53.6px at 16px.
       Below 360px both step down again.

    4. ADDED `--rockpool-gold-ink: #B35C00` (4.72:1 on white) for the amber
       fallback note, and corrected the comment on `--rockpool-gold-shade`.
       The design pack's table claims that shade is 4.5:1 on white; it
       measures 3.54:1, so it cannot carry 11.5px body text.

    5. `toSmallVariant` moved from hubs.page.ts to src/app/utils/inat-photo.ts
       when the hub page became its second consumer, as decorative-circles
       did before it.

    6. The project's FIRST Angular unit tests. `ng test` was configured but
       had no spec files; `npx ng test --configuration=ci
       --browsers=ChromeHeadless` now runs 7 specs covering the link builder.
       Note this is NOT part of any npm script yet.

    7. Tidied an orphaned doc comment left in src/app/models/hub-stats.ts by
       the story 7.2 rewrite.

Redesigned 2026-09-24 — brand alignment (client cleared a departure from his
mock-up)

    Source: The Rock Pool Project Brand Guidelines, Feb 2025 by Elixel
    (docs/client-provided/branding in the RockPool bmad repo).

    1. THE ROW IS NOW A TIDAL BLUE PANEL with generated bubbles, white
       figures and Ocean Spark tint labels — the client's choice from three
       directions shown at 390px. Circles are "a key graphical element...
       evoking seawater bubbles" (Shapes, p28), so the decoration is the
       brand's rather than a border.

    2. THE PANEL IS THE DEEPER BLUE (--rockpool-blue-shade), not Tidal Blue.
       The guidelines' own accessibility page (p22) marks white "Normal Text"
       on Tidal Blue as AA. It MEASURES 4.12:1, under the 4.5:1 AA requires.
       On the deeper blue white is 7.18:1 and the Ocean Spark tint 6.19:1.
       This is the second measured error found in client-supplied colour
       documentation, after the Golden Shore shade claim.

       NOTE the hub CARDS and the badge grid still put small white and Ocean
       Spark tint text on Tidal Blue, so they carry the same fault. Recorded
       in story 8.1 as deferred; story 7.4 touches those cards and is the
       natural place to fix them.

    3. ICONS ARE REAL HEROICONS v2 OUTLINE, vendored as paths in the
       component (MIT). The guidelines name the set explicitly (p29): "we use
       Heroicons (outlined) as the primary icon set". Hand-drawn look-alikes
       would have met the letter of that and not the point. Note the rest of
       the app still uses Ionicons — an icon sweep is its own story.

    4. THE LINK AFFORDANCE IS AN ARROW, NOT AN UNDERLINE. The first person
       shown the design asked what the orange underline meant, which is all
       the evidence a hint needs to be replaced. Linked figures now carry a
       Golden Shore tint arrow-up-right (4.26:1 on the panel, past the 3:1 a
       non-text graphic needs) and the panel says in words which three
       figures open iNaturalist.

    5. BUBBLE OPACITY IS CAPPED AT 0.25, via a new `maxOpacity` option on
       decorativeCircles. A bubble behind text is a second background: at the
       generator's own 0.58 it lightened the panel enough to drop the label
       from 6.19:1 to 3.41:1. At 0.25 it holds 4.75:1. Measured on the
       rendered page, not estimated.

    6. Labels reserve two lines whatever they need, because "rarity points"
       wraps where "records" does not and the row ended ragged.

Highlights redesigned 2026-09-25

    Two Tidal Blue cards side by side, in the shape of the achievements badge
    grid, replacing the two thin rows in a white panel. The species photo was
    a 44px thumbnail and is now a 104px circle: the photo is the reason those
    cards exist, and it was the smallest thing on them.

    POINTS ON BOTH. The rarest find already showed its rarity; the most
    spotted now does too, so the pair carry the same unit and can be read
    against each other — a common species at 2 pts beside a rare one at 14
    says something the counts alone did not.

    SERVER CHANGE: serialiseTotals now stores `score` on `topSpecies`. It was
    already in the accumulator, so this is one line, but note the field only
    appears on a hub doc once rebuildHubStats (or a per-event refresh) has
    run again. The client types it optional and HIDES the pill when it is
    missing, rather than printing "0 pts" over a species whose document
    simply predates the field.

    Same deep blue as the at-a-glance panel, for the same reason: white at
    10.5px on Tidal Blue proper is 4.12:1 and fails.

CONTRAST DEBT on the hub page — measured 2026-09-25, for the app-wide sweep

    The page was built on --rockpool-blue-shade, which passed. The client
    asked for Tidal Blue across the whole page ("I want all the blues on this
    page to be the original tidal blue... I will do an accessibility sweep
    later and ensure it is consistent throughout the whole app"), so the
    figures below are knowingly accepted for now and are recorded here so the
    sweep does not have to derive them again.

    Everything is against Tidal Blue #2176FF unless stated.

        white, 16px bold  (the figures)           4.12:1   needs 4.5   FAIL
        white, 14px bold  (species names)         4.12:1   needs 4.5   FAIL
        Ocean Spark tint, 10.5px (labels, hint)   3.55:1   needs 4.5   FAIL
        white arrow, 8px  (non-text graphic)      4.12:1   needs 3     pass
        Midnight Tide on the Golden Shore pill    9.94:1   needs 4.5   pass

    And behind a decorative bubble, which is a second background:

        white over the heaviest bubble (0.59)     3.21:1   needs 4.5   FAIL
        Ocean Spark tint over the same bubble     2.76:1   needs 4.5   FAIL

    THE SAME FAULT ALREADY EXISTS on the hub cards and the achievements badge
    grid; it is recorded in story 8.1 as deferred. So the sweep is one
    decision applied in three places, not three decisions.

    THE FIX, when the sweep happens, is a ground that carries small text:
    --rockpool-blue-shade #1753B3 gives white 7.18:1 and the Ocean Spark tint
    6.19:1, and capping bubbles behind text at 0.25 opacity (the maxOpacity
    option on decorativeCircles) keeps them there.

    CHANGED ALREADY, because it was a legibility problem rather than a
    borderline ratio: the link arrow was the Golden Shore tint, which is
    2.45:1 on Tidal Blue — under the 3:1 a non-text graphic needs, on an 8px
    glyph. It is white now. Gold stays on the points pills, where it sits
    behind dark text rather than in front of a blue ground.

Species card rebuilt 2026-09-25 from the design handoff

    Source: ~/Downloads/design_handoff_species_card, "Tidal Blue, Horizontal
    — variant B". Replaces the two-up grid built earlier the same day.

    Built to the handoff's figures, verified against computed style rather
    than by eye: card #2176FF / 20px radius / 20px padding / 16px gap, one
    Ocean Spark circle 110px at 0.55 clipped at bottom:-40 right:-30, photo
    80px with a 3px rgba(255,255,255,0.25) ring, label 11px/700/0.08em in
    #D1F4FF, name Chivo 700 20px, pill #FDBD19 on #191D2D at 12px/700,
    999px radius, 4px 10px padding.

    TWO UP, NOT STACKED (changed on request, 2026-09-25). The handoff's card
    is a ROW, and a row does not fit two to a 390px screen: each card gets
    174px, 134px inside its padding, and the 80px photo plus its 16px gap
    leaves 38px for the species name. So the composition is stacked inside
    each card — photo, label, name, pill — and everything else is the
    handoff's: the colours, the 3px photo ring, the type, the pill, the
    clipped Ocean Spark circle.

    Two figures moved with it, both measured rather than guessed: the photo
    is 92px rather than 80 (the unwound row leaves width to spend, and the
    photo is the point of the card), and the name is 17px rather than 20
    ("Velvet Swimming Crab" takes three lines at 20px in a 146px column and
    two at 17px). Verified across five hubs: cards stay equal height, no name
    overflows, and the page never scrolls sideways.

    TWO DELIBERATE DEVIATIONS:

      1. Chivo for the label and the pill, where the handoff asks for
         Montserrat. Montserrat is the brand's secondary face and legitimate,
         but the app loads Chivo only and uses it everywhere; one card in a
         second face would read as a mistake, and adding a webfont for two
         small elements is a real cost. Revisit if Montserrat is introduced
         app-wide.

      2. No `transform: scale(1.08)` on the image. It is in the reference
         HTML but not in the README's layout spec, and it exists to hide the
         edges of a low-res placeholder cut from a screenshot. Real iNat
         photos do not need it.

Hub page restructured 2026-09-25 — TRIED AND REVERTED, see the note below

    At a glance is now: title + a "Verified records" pill, rarity points as a
    40px headline, then a 2x2 grid of translucent tiles for records, species,
    people and events, each linked tile carrying a Golden Shore arrow. One
    Ocean Spark circle clipped by the top-right corner.

    Rarity points leads because it is the one figure here iNaturalist cannot
    show: it is the project's own measure.

    Highlights are PALE cards now — photo, label, name, points pill — rather
    than blue ones. This is the one part of the page that got easier to read:
    ink on #F7F8FF is 15.8:1 and the muted label 6.21:1, against 4.12:1 and
    3.55:1 when they were white on Tidal Blue.

    COMPONENT: src/app/components/stat-bar became stat-tiles, since it is no
    longer a bar — a hero plus a tile grid, with the coloured panel owned by
    the page so the same block can sit on a profile later (story 8.2). The
    vendored Heroicons went with the redesign: the mock-up has no icons in
    the tiles. Only the arrow glyph remains.

    ADDED CONTRAST DEBT, measured. A translucent WHITE tile lightens the
    ground, so everything on a tile is worse than on the flat panel:

        white value on a tile          3.26:1   needs 4.5   FAIL
        Ocean Spark tint label         2.81:1   needs 4.5   FAIL
        Golden Shore arrow             1.93:1   needs 3     FAIL

    FOR THE SWEEP: darkening the tile instead of lightening it fixes all
    three without touching the layout, because it moves the ground away from
    the text rather than toward it. Measured on Tidal Blue:

        tile at rgba(0,0,0,0.12)   white 5.11   label 4.40   arrow 3.03
        tile at rgba(0,0,0,0.18)   white 5.71   label 4.92   arrow 3.39
        tile at rgba(0,0,0,0.25)   white 6.52   label 5.62   arrow 3.87

    0.18 clears every threshold and still reads as a tile on the panel.

REVERTED 2026-09-25 — the hero-and-tiles pass above was backed out

    Tried on request from a client mock-up, then reverted on request the same
    day: "Actually, I think I prefer the previous version."

    The page is back to the version before it:

      - The at-a-glance row of five figures, each a Heroicon in a translucent
        circle with its value and label beneath, on a Tidal Blue panel with
        generated bubbles. Rarity points sits in the row rather than leading
        as a headline.
      - Species cards two up, variant B's styling in a stacked composition,
        92px photos.
      - The component is `stat-bar` again, with the icon glyphs restored.

    Nothing was committed between the two, so this was a reconstruction
    rather than a git revert. The hero-and-tiles version is described above
    if it is ever wanted back; its own contrast figures are in that section.

    STILL TRUE from that pass, and worth keeping in mind for the sweep: pale
    highlight cards read far better than blue ones (15.8:1 against 4.12:1),
    so if the sweep wants a quick win on this page, the species cards are it.

At-a-glance matched to the achievements page, 2026-09-25

    The hub's row sat in a Tidal Blue panel with white chips while the
    achievements row sat on a light ground with coloured ones. Same
    component, same five figures, and they read as two different products.
    The hub now takes the light treatment: pale ground, a tinted chip per
    measurement, dark figures, a centred hint.

    WHAT WENT WITH THE PANEL: its generated bubbles, and `circles` on the
    page component with them. The species cards below are still Tidal Blue,
    so the page keeps its colour where the photographs are.

    A gap the change exposed: `people` had no chip colour of its own and fell
    back to the base blue, so it sat beside `records` wearing the same chip.
    It now shares the violet with `hubs`, which is safe because the two never
    appear in one row — a hub page counts people, a profile counts hubs.

    THIS ALSO PAYS DOWN CONTRAST DEBT rather than adding to it. The figures
    on this row were white on Tidal Blue (4.12:1) and the labels Ocean Spark
    tint (3.55:1), both failing; they are now dark ink and muted grey on a
    near-white ground. The debt note earlier in this file still applies to
    the species cards and the hub cards, but no longer to this row.

More for the sweep, 2026-09-28

    The waiting-for-an-ID strip (story 8.4) carries a 2px Ocean Spark outline
    on white: 2.68:1, under the 3:1 a boundary wants as a non-text graphic.
    Chosen for the lighter brand blue with that known. #0090DC gives 3.49:1
    and #0087CE 3.92:1, and both still read as Ocean Spark — so this one is a
    one-line fix whenever the sweep happens.

    Everything else in that strip clears comfortably on white: lead 16.73:1,
    body 6.57:1, action line 7.18:1, and the icon at 4.18:1 on its chip.
