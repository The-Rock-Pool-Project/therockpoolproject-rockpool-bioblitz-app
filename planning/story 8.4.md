Story 8.4 — Records waiting for an ID

Source: Ben's mock-up ("163 records awaiting verification — Help identify and
get them counted!"), raised again 2026-09-28. Decisions and build same day.
Feature: Hubs & Gamification
Tier: Should
Estimate: 3-4h (built in one pass)
Depends on: Story 7.3 (the hub figures) and 8.2 (the personal row)
Blocks: None

User story
As a hub member, I want to see how many records at my hub are still waiting
for an identification, so that the backlog is something I can help clear
rather than something invisible.

As a participant, I want to see how many of MY records are waiting, so I
understand why they are not counting yet.

Description
A call-to-action strip under the at-a-glance row on both screens. It is a
prompt, not a statistic — which is why it is a strip and not a sixth figure
in the row, whose cells are sized for five.

WHY IT MATTERS. The whole app counts research grade (story 7.3): a record
scores nothing until the community agrees on its ID. So a backlog is points
a hub or a participant has already earned and cannot see, and the only thing
that clears it is somebody looking.

Measured live on the umbrella project, 2026-09-28:

    Ovingdean hub (place 222166)   research 1196   needs_id 484   casual 0
    One participant (kimbog)       research  121   needs_id  45   casual 0

Decided 2026-09-28:

    1. FROM INATURALIST, not from our own data. Firestore stores no quality
       grade — syncObservations collapses it into a nullable `actualScore` —
       so "not verified" there means `actualScore == null`, which also
       swallows CASUAL records that can never reach research grade. Our
       observations also cover only synced events and stop updating five days
       after an event ends, so a backlog figure from our data would be both
       wrong and frozen.

    2. A STRIP, NOT A SIXTH FIGURE. It asks for something; the row states
       things.

    3. THE HUB STRIP OPENS iNAT'S IDENTIFY TOOL, filtered to the hub's place
       and needs_id. The personal strip opens the ordinary list instead:
       Identify filters your own observations out, and a participant cannot
       agree with their own ID, so sending them there would open an empty
       grid and ask for something iNaturalist will not let them do.

    4. THE FIGURE FOLLOWS THE YEAR TABS on the hub page, like every other
       figure in that row. Costs one extra call per hub per period.

    5. CASUAL RECORDS ARE EXCLUDED, deliberately. `needs_id` is the set that
       can still be confirmed, so it is the actionable number. Both places
       measured zero casual, but that is not guaranteed elsewhere — never
       describe the figure as "the rest of the records".

Design

    SERVER — functions/src/hubInatCounts.ts

    `InatQualityGrade = "research" | "needs_id"`, and `CountQueryOpts.grade`
    defaulting to research. Set at the existing `quality_grade` line so every
    expected query string in the twin specs stays byte-identical.

    `HubCounts` gains `needsId`. `fetchHubCounts` makes a fourth call in the
    same `Promise.all` — all four or nothing, because the write is a single
    merge and a hub whose tally alone had failed would publish a figure that
    disagreed with the list it opens.

    COST: `REQUESTS_PER_PERIOD` is now 4, so ten hubs across four periods is
    ~160 requests an hour rather than ~120 — most of three minutes against
    the client's 60/minute bucket. The scheduled function's timeout went from
    300s to 540s with it. Past roughly eighteen hubs the bucket alone would
    outlast even that, and the per-hub loop will want batching.

    CLIENT — src/app/models/hub-stats.ts

    `InatCounts.needsId?` is OPTIONAL and must be read with
    `typeof x === 'number'`. `inatListUrl` gains `grade` and `identify`;
    `identify` swaps the path and touches no parameter, which is why it
    cannot put the client's builder out of step with the server's.
    It also ignores `species` when set: the Identify tool has no species view.

    CLIENT — src/app/services/inat-counts/inat-counts.service.ts

    A third call, DELIBERATELY NOT equal to the other two: records and
    species decide whether the row can show iNat's figures at all, so their
    failure propagates and the page falls back. The tally only decides
    whether one prompt appears, so it catches its own failure and resolves
    undefined.

    COMPONENT — src/app/components/verify-strip/

    Icon is Heroicons `shield-check` (swapped from `check-badge` on request,
    2026-09-28). White ground inside a 2px OCEAN SPARK outline (also on
    request, replacing first a tinted panel and then a Tidal Blue outline):
    the outline does the separating and reads as something to press.

    The outline is 2.68:1 on white, under the 3:1 a boundary wants as a
    non-text graphic — taken knowingly for the lighter brand blue. The
    nearest passing steps are #0090DC (3.49:1) and #0087CE (3.92:1), both of
    which still read as Ocean Spark. Logged with the sweep in story 7.3. Midnight
    Tide lead 16.73:1, muted body 6.57:1, blue-shade action line 7.18:1 — all
    clear. The arrow is the same one the stat row uses; NOT Golden Shore,
    which story 7.3 measured at 1.93:1 and replaced.

    Three states:

        count > 0      the strip, linked
        count === 0    a quiet centred line, NO link — a call to action
                       pointing at an empty grid is worse than a sentence
        unknown        nothing at all

    WORDING. "Waiting for an ID", never "awaiting verification": needs_id
    includes records identifiable only to genus, which will never reach
    research grade however long anyone looks. The internal name may promise a
    state change; the sentence a participant reads may not.

Acceptance criteria

    Given a hub with records needing an ID, the strip shows that count and
    opens the Identify tool filtered to the hub's place and needs_id.

    Given a year is selected, both the figure and the link cover that year.

    Given a hub whose records all have agreed IDs, a line says so and does
    not link.

    Given a hub doc with no iNat block, or one written before this field
    existed, NOTHING is shown.

    Given a participant, the strip counts their own records, opens the
    ordinary list, and says that someone else must agree with the ID.

    Given the tally call fails but the other two succeed, the row keeps its
    iNaturalist figures and links, and only the strip disappears.

Tests

    functions/test/hubInatCounts.test.ts — four new buildCountQuery cases
    (default grade named explicitly, needs_id, needs_id with a year, needs_id
    for a user). 77 passing.

    src/app/models/hub-stats.spec.ts — the same four as twins, plus three
    UNPAIRED cases about which page the link opens (Identify for a hub, the
    list for a participant, no species view on Identify). Marked unpaired in
    a comment so nobody "fixes" the asymmetry with a phantom server test.

    inat-counts.service.spec.ts — the third call, needsId in the result, the
    tally failing alone, and records still throwing. Two existing assertions
    had to change: one looped over every call asserting research grade, and
    the cache test counted calls in twos.

    verify-strip.component.spec.ts — the three states, with `0` called out,
    plus the copy for both audiences, the year clause and the singular.

    Client suite is 36 specs.

Verification

    Driven in the browser across all four states: menai-bridge (356 waiting,
    100 with 2025 selected and d1/d2 on the link), castle-beach (settled),
    mount-batten (counts but no tally — hidden), firestone-bay (no iNat block
    — hidden).

    NOT YET VERIFIED, and it needs a human: iNaturalist bot-challenges this
    environment's browser, so the Identify URL has never been opened. The API
    confirms the filter set and it is the same host the app already links to,
    but someone should tap it on a real device before this ships — the
    year-scoped hub link especially, which nobody has opened.

    Also worth knowing before launch: the Identify tool is desktop-shaped. It
    loads on a phone but is cramped.

Rollout note

    No live hub doc has `needsId` until `refreshHubCounts` runs after a
    deploy. Until then every hub strip is correctly invisible — which will
    look exactly like the feature not working.

Condensed to one line 2026-09-28

    The strip began as three lines — a count, an explanation, an action — and
    was heavier than the row of figures it sits under. It is now one line:
    shield, sentence, arrow.

    WORDING RETURNED TO THE CLIENT'S OWN: "31 records awaiting verification",
    which is what Ben's mock-up says. The reservation stands and was
    overruled knowingly — needs_id includes records identifiable only to
    genus, which will never reach research grade, so the phrase promises
    slightly more than the figure can deliver.

    "31 of your records" was tried on the achievements page and wrapped to
    two lines at 390px, which defeats the point; on a screen where every
    figure is already the participant's own, "your" was saying nothing the
    context did not. The aria-label still says "of your records", because a
    screen reader can arrive at that line cold.

    WHAT THE BODY COPY TOOK WITH IT, and where it needs to go: the
    participant's version explained that somebody ELSE has to agree with the
    ID. That is the one thing about this figure a participant can misread, so
    it belongs in the badge help modal — story 8.3, which is not built yet.
    If 8.3 is dropped, this needs another home.
