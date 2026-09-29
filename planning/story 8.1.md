Story 8.1 — Achievement badges

Source: Phase 2 catch-up with the client (transcript:
bmad/docs/transcripts/The Rock Pool Project - Phase 2 Disc and catch up with
Buzz .vtt). Costed as part of "Personal Results, Badges & Hub Stats"
(17-costing-personal-results-badges.html, £6,650 / 70h) — badge rules & award
engine 10h, badge design & assets 4h.
Feature: Hubs & Gamification
Tier: Should
Depends on: Story 7.1 (hub attribution — the Wanderer badge reads `eventHubs`)
Blocks: Nothing. Personal stats (the other half of the costed item) is a
sibling, not a prerequisite.

User story
As a participant, I want recognition for what I have recorded over time, so
that coming back and recording more feels like it adds up to something.

As The Rock Pool Project, I want that recognition to keep people recording,
without pushing them toward any particular species or target.

What the client actually asked for

    Ben, on purpose: "the incentivization isn't really to push them
    necessarily to any particular target, any particular species, or to
    achieve anything in particular with their data collection. It's more of a
    kind of a RECOGNITION thing, really, to sort of incentivize people to keep
    going and keep collecting data."

    Ben, on scope: Rosie's R Shiny prototype had "only five or six in that one,
    and that's enough for us to start."

    Ben, on tiers: "gold is something that you really have to, like, do quite a
    bit to get."

    Alcwyn, on the real requirement: "no matter how much thought we put into it
    in advance, in a year's time [we're] going to look back and think, oh, it'd
    be good to have this... if we can build a system which is FAIRLY EASY TO
    ADD NEW BADGES... you need to have the mechanisms in place to kind of stack
    these up and get them to trigger."

    Alcwyn, on progression: "it's kind of important to be like, you've done
    this, but actually your next thing is going to be this, to try and move
    them from new through the levels of competency."

    Both, on discovery: unearned badges must be visible and "greyed out", with
    progress shown — "if they don't know about it, they won't try and collect
    it."

THE FINDING THAT SHAPES EVERYTHING: thresholds cannot be guessed

    Ben's worked example was "a crab badge, which you could get bronze if you
    discovered 5 species of crab, silver if you've discovered 8, and gold if
    you did 12."

    Measured against the live umbrella project (220230) on 2026-09-14:

        Brachyura (true crabs)          21 species in the whole project,
                                        ever, from 3,006 observations
        best any individual has managed  7 species

    So on those numbers: bronze is reached by nearly everyone who tries, and
    SILVER AND GOLD HAVE NEVER BEEN REACHED BY ANYONE. Gold would require 57%
    of every crab species the project has ever recorded. The badge would be an
    easy bronze followed by a visible dead end — worse than no badge.

    The calibrated equivalent is 3 / 5 / 7, which measures 61% / 28% / 5.6%.

    This is not a criticism of the client's instinct; it is why instinct is the
    wrong tool for this particular number. Hence the policy below.

Decisions

    1. THRESHOLDS ARE FIXED NUMBERS, DERIVED FROM THE DISTRIBUTION.

       A badge states a real number ("7 crab species"), because that is legible
       to a participant and nobody can be demoted when someone else overtakes
       them. But the numbers come from `scripts/calibrate-badges.mjs`, which
       measures the live population, rather than from a guess.

       Percentile thresholds ("top 5%") were considered and rejected: opaque on
       a badge card, and they can take a tier away from someone who has done
       nothing wrong.

       Ceilings rise as more places are surveyed, so the ladders go stale. The
       script is the check — run it before each discovery session and whenever
       the badge set changes. Every tier must have been reached by at least one
       real person; that is the test Ben's crab numbers failed.

    2. BADGES ARE NEVER REVOKED. Once a tier is earned it is permanent.

       iNat identifications change. A species can be re-identified, and a
       distinct-species count can therefore go DOWN. Without stickiness a
       participant could lose a badge they had already been shown, which is the
       worst possible outcome for a feature whose entire purpose is
       recognition.

       This also settles a UX question the costing left open. The costing says
       badges are "awarded automatically as observations are verified", and
       verification (iNat quality_grade = research, stored as a non-null
       `actualScore`) can lag by days or weeks. Because tiers are sticky and
       can only ever rise, progress can be computed from ALL of a
       participant's records — so they see movement the moment they record,
       rather than waiting on the iNat community.

    3. SIX BADGES, EACH A DIFFERENT SHAPE OF QUERY.

       Alcwyn noted that "if one is number of events you do or number of
       records and one's number of crab species, it's different coding
       basically." That is the reason to ship one of each kind first: it proves
       the engine is general before more badges are added to it.

Badge set

    Badge         Metric                            Bronze  Silver  Gold
    ------------  --------------------------------  ------  ------  ----
    Rock Pooler   records                               10      50   200
    Naturalist    distinct species                      20      60   150
    Regular       distinct events with >=1 record        3       8    20
    Wanderer      distinct hubs visited                  2       4     6
    Crab Hunter   distinct Brachyura species             3       5     7
    Rare Find     distinct species scoring >=60          1       3     6

    Measured reach, 2026-09-14. Rock Pooler is the full 500-observer
    distribution; the rest are a 45-observer spread (1,623 records down to 16),
    because those metrics need a per-user API call each.

        Rock Pooler   100%  /  33.2%  /   5.2%
        Naturalist     60%  /  33.3%  /  11.1%
        Crab Hunter    62%  /  28.9%  /   2.2%
        Rare Find      44%  /  15.6%  /   4.4%

    Rock Pooler's bronze reads 100% because iNat's observers endpoint returns
    at most 500 of the 909 participants, so everyone quieter than ~15 records
    is invisible to the measurement. Those are exactly the people bronze is
    for. Not a problem, but do not "fix" it by raising the threshold.

    A NOTE ON HOW THAT NUMBER WAS GOT, because it bit once. Sampling one page
    per quartile over-weights the very top when a distribution is this bimodal
    — most people record once at one event, a few record hundreds. It made
    Rock Pooler's silver and gold both read 33%, as though gold were no harder
    than silver. Record counts come free on the observers endpoint, so that
    metric now uses the whole population and the tiers separate properly.
    Metrics needing a per-user call are still sampled, and still carry that
    bias.

    Regular and Wanderer are not calibrated here: they depend on our own event
    and hub attribution rather than on iNat, so they must be measured against
    Firestore once `rebuildHubStats` has run on prod.

Three things inside that table that are easy to get wrong

    RARE FIND MUST NOT USE "BEST SINGLE SCORE".

        Two reasons, both measured. Real rarity points run 1-100 and 20.6% of
        the dataset's 37,810 taxa score the maximum, so a personal best of 100
        distinguishes nobody. Worse, `fallbackUnknown` is 200
        (functions/src/assets/rarity_scores.json) — above the real range — so
        an UNIDENTIFIABLE record would outrank every genuine find and top the
        badge. The engine's own comment calls that fallback a flag "for
        review". Records scored by the fallback are therefore excluded.

    THE RARITY BAR IS 60, NOT 90.

        The dataset spans all of iNat, most of it terrestrial. The marine
        species people actually record here are common: measured across 24
        observers, the species they recorded score median 14, p75 25, p90 36.
        At a bar of 90 the median participant has zero rare finds and the best
        has three — gold unreachable again. At 60: median 2, p90 5, best 10.
        `--rare-bars` prints this sensitivity table.

    WANDERER DEPENDS ON HUB ATTRIBUTION.

        It reads `eventHubs/{slug}.hubId` from story 7.1. On staging that
        attributes 21 of 219 events, because staging holds only two hub docs.
        The badge is meaningless until `rebuildHubStats` has run against prod
        with `inatPlaceId` and `aliases` populated on the real hubs.

Explicitly out of the first set

    ANYTHING REWARDING VERIFICATION WORK. Both Ben and Alcwyn wanted it — "it'd
    be amazing to give them a badge for that... it's something we're looking to
    encourage people to do". But Ben confirmed the blocker: iNat "wasn't set up
    to do specifically that", and a record carries no field listing who
    validated it. Parked with the reason, not forgotten.

    Team and community badges. Thin data until the volunteer/validation work
    exists.

    Per-event or per-year badges. The client's framing is lifetime recognition.

Technical notes

    1. Badge definitions are DATA, not code

        const BADGES = [
          { id, name, description, metric, tiers: { bronze, silver, gold }, icon }
        ]

        `metric` names one of a small set of reducers over a participant's
        observations:

            countRecords
            countDistinctSpecies
            countDistinctEvents
            countDistinctHubs
            countDistinctInClade(taxonId)
            countDistinctRareSpecies(minPoints)

        Adding a badge is then a new entry in the array, and only sometimes a
        new reducer. That is what "fairly easy to add new badges" has to mean
        concretely — it is the acceptance test for the engine design, not a
        nice-to-have.

    2. Everything needed is already on the observation document

        `observations/{id}` carries eventId, userId, taxonId, taxonAncestry,
        score, actualScore, timestamp (functions/src/syncObservations.ts).
        Clade membership is a substring test against `taxonAncestry`; hubs come
        from `eventHubs`; verification is `actualScore !== null`.

        No schema change to observations is required.

    3. Storage: `userBadges/{uid}`

            { badgeId: { tier, earnedAt }, ... }

        Written with merge, and a tier is only ever raised — never lowered,
        never removed. Rules: `allow read: if isAuthed(); allow write: if
        false;` — same shape as `hubStats`.

    4. Trigger: the hook that already exists

        `syncSingleEvent` (functions/src/syncObservations.ts) already calls
        `refreshHubStatsForEvent` after `recalculateStatsForEvent`. Badge
        recomputation goes in the same place, for the users touched by that
        sync. Same pattern, same file, already proven in story 7.1 — including
        the rule that a rollup failure must never fail the sync that triggered
        it.

    5. Progress, not just awards

        The client asked for the next step to be visible. The stored document
        holds earned tiers; the CURRENT value of each metric is also needed so
        the UI can render "12 of 20 species". Store both, so the page is one
        read.

Acceptance criteria

    Given a participant crosses a tier threshold, when their event next syncs,
    then the tier is written to `userBadges/{uid}` with the time it was earned.
    Given a participant's species count later falls (a re-identification), then
    the tier they already hold is retained.
    Given a badge they have not earned, when the Achievements tab renders, then
    it is still shown, visibly unearned, with progress toward the next tier.
    Given the calibration script is run, then it reports every tier's reach and
    flags any tier no one has reached.
    Given a record scored by the unknown-taxon fallback, when Rare Find is
    computed, then that record is excluded.
    Given an event with no hub attribution, when Wanderer is computed, then it
    contributes nothing rather than counting as an unknown hub.
    Given `rebuildHubStats` has never run, then Wanderer shows zero rather than
    erroring.

Open questions

    Does "attended an event" mean recording at it, or joining it? This spec
    assumes >=1 record, which is simpler and defensible, but it means someone
    who came along and recorded nothing gets no credit for turning up.

    Badge names are placeholders. Ben asked for "some fun things in there" and
    for the set not to be "too predictable" — worth the client's own words
    rather than ours.

Estimate breakdown

    Badge definitions + reducers                      3-4h
    Award engine + userBadges storage                 3-4h
    Hook into syncSingleEvent + backfill callable     2-3h
    Achievements page (earned, unearned, progress)    5-6h
    Badge icon assets (6 badges x 3 tiers)            4h
    Calibration + verification against real data      2h

    Costed as 10h engine + 4h design. The page itself sits inside the separate
    14h "Personal results screen" line.

Contrast findings against the Claude Design pack (measured 2026-09-14)

    The pack's token table asserts that Golden Shore SHADE #D26D00 is 4.5:1
    on white, and uses it for the word "Gold" specifically to solve contrast.
    Measured, it is 3.54:1 — it fails at the 11px it is used at. The lightest
    shade on that hue that actually clears 4.5:1 is #B75F00.

    The Next-up card puts small text on Tidal Blue and hits the same wall the
    hub cards did:

        white body text 12.5px          4.12:1   needs 4.5
        eyebrow #D1F4FF 10px            3.55:1   needs 4.5
        title 17px bold                 4.12:1   needs 4.5

    Built to the design as supplied, with the client's standing preference to
    settle contrast separately. The fixes are small when wanted: #B75F00 for
    the word "Gold", and either a darker card ground or larger text on the
    Next-up card. Tidal Blue simply cannot carry small text — white on it is
    4.12:1 at best.

Files

    scripts/calibrate-badges.mjs      threshold calibration (done)
    planning/badges-design-brief.md   design stage brief (done)
    functions/src/badges.ts           definitions, reducers, award engine
    functions/src/syncObservations.ts hook alongside refreshHubStatsForEvent
    firestore.rules                   userBadges
    src/app/pages/me/                 the Achievements tab

Next-up card removed 2026-09-28

    "Can we remove the next up card? It doesn't really help."

    It featured the badge closest to its next tier, with a progress bar and a
    line of copy. Removed along with everything that only served it:
    `NextUp` and `pickNextUp` in src/app/models/badges.ts, the `.next` block
    in me.page.html, and its styles.

    One thing it quietly owned had to move. The footnote used
    `nextUp === null` to mean "every badge is gold"; that now asks the
    summary directly — `goldCount === badgeCount` — which is what it meant
    all along.

    `BadgeProgress.remaining` and `.nextTier` survive: the grid's progress
    text uses them.

Screen tidied 2026-09-28

    "This is getting messy." Six blocks had stacked between the header and the
    badge grid, each with its own voice. Three changes, all subtractive:

    1. THE HERO IS GONE and its figure moved into the badges heading — "11 of
       18 tiers · 2 at gold", or "6 badges to collect" for a new participant.
       The page had been counting the same six cards twice in two different
       units, 300px apart. The screen now opens on the at-a-glance figures,
       which are concrete, rather than on an abstract tier count.

    2. THE TAP HINT IS GONE. The arrows on the linked figures already say it,
       and it had been sitting between the figures and the prompt below them.

    3. The awaiting-verification strip is one line (see story 8.4).

    Both branches of the new heading were checked against the fixture, new
    participant and established.

Badge grid reworked 2026-09-28

    "I want to improve the look of the icons and UI in this area." Two icon
    languages were sharing one screen: the at-a-glance row drew vendored
    Heroicons on a 24-unit grid, and ten pixels below it the badge grid drew
    six hand-drawn glyphs on a 76-unit grid at more than twice the stroke
    weight, each inside a disc, an inner ring and an arc.

    Three treatments were rendered side by side and the client chose blue
    cards with full-strength brand chips.

    1. HEROICONS, KEYED BY MEASUREMENT. Rock Pooler is document-text, the same
       glyph the records figure carries; Naturalist magnifying-glass; Regular
       calendar; Wanderer map-pin. Badge and figure now share a picture as
       well as a colour. Fetched from the published v2.2.0 SVGs and diffed
       against the four already vendored in components/stat-bar — identical,
       so the earlier vendoring was accurate.

       Rare Find is SPARKLES, not the star it was: the row's rarity-points
       chip is a star and the two sit a few pixels apart.

       Drawn at Heroicons' own 1.5, not the row's 1.6. That 1.6 is a
       deliberate thickening for an 18px chip; at 34px the published weight
       is the one that looks right.

    2. THE CRAB IS STILL HAND-DRAWN and still the odd one out — Heroicons has
       no crab and the brand pack holds no vectors, so the original is with
       Elixel. It was re-expressed on the 24-unit box by transforming the
       existing path (scale 20/28, recentred), not retyped, so the shape
       chosen from four candidates is the shape that shipped.

       Checked against its neighbours at 150px, which is where this kind of
       thing is actually decidable: shell, eye stalks, claws and legs all read
       at the same stroke weight. A redraw with a closed shell was tried and
       was worse. At 72px it is the densest of the six and slightly mushier
       than a two-stroke Heroicon — the honest state of it until a vector
       arrives.

    3. THE MARK IS NOW A CHIP. Disc, inner ring and tier-coloured fill are
       gone; each badge carries its own brand colour, borrowed from the stat
       row and keyed by measurement so reordering cannot reshuffle them.
       Crab Hunter is the sixth badge with no twin in the five-figure row, so
       it takes Midnight Tide.

           records  Tidal Blue       white      4.12     crabs  Midnight  16.73
           species  Ocean Spark      midnight   6.25
           events   Soft Rose Shell  midnight  10.79
           hubs     header violet    white      5.30
           rare     Golden Shore     midnight   9.94

       EVERY CHIP KEEPS ITS COLOUR AT TIER 0. Draining an unearned badge would
       meet a new participant with six washed-out cards, which is the opposite
       of what the screen is for. Checked against the `new` fixture.

       A HAIRLINE WHITE RING hugs the chip. Not decoration: the records chip
       is Tidal Blue on a Tidal Blue card, so without it one of the six has no
       visible chip. It was 2.5 units first and read as a second ring
       competing with the arc; at 1.5 it separates without competing.

       Several chips are LOW contrast against the card — Ocean Spark 1.54:1,
       records 1.00:1 — which is fine because nothing rests on the chip being
       visible: both inks read against the card itself (white 4.12, midnight
       4.06), so the icon survives where its chip does not.

    4. THE PROGRESS TRACK IS DARK NOW, --rockpool-blue-shade rather than a 32%
       white wash. This is a consequence of dropping tier from the disc: the
       ring became the only picture of progress, and gold on the white wash
       measured 1.52:1 — filled and unfilled were not tellable apart. On the
       blue shade the arc is 4.26:1.

    5. TIER IS ONE PILL, replacing three pips and a word beside them. Gold is
       a solid Golden Shore pill with Midnight on it (9.94); bronze and silver
       are outlined, because a translucent white fill lightens the ground
       under white text, which is the one direction it cannot afford to move.

       Tier 0 says "NOT YET". This reverses the earlier decision to say
       nothing there — that only worked while the pips occupied the row, and
       without them the cards sat at two different heights.

    6. THE DECORATIVE CIRCLES are gone from these cards. The chip is now the
       card's colour accent and a pale circle behind it made two competing
       ones. utils/decorative-circles stays; the hub cards still use it.

    REMOVED as dead with this: BadgeProgress.pips, the mark's `ground`,
    `arcTone` and `showArc` inputs and the four getters serving them, and the
    --badge-track token. me.page.html was the only caller left and passed none
    of them — the Next-up card that did went on 2026-09-28.

    New: badge-mark.component.spec.ts. The test that earns its keep asserts
    every key in BADGES has a chip colour and a glyph, since a seventh badge
    would otherwise land on the fallback — a card that looks finished, in the
    wrong colour, with nothing failing anywhere. Client suite is 46 specs.

    NOT DONE, and still owed: the tier names themselves. Bronze/silver/gold
    is placeholder and now sits in a pill where it is more prominent than it
    was as a word beside three pips.

Badge cards to the handoff, variant 2a — 2026-09-28

    Source: ~/Downloads/design_handoff_badge_cards, "Blue cards, tier-coloured
    discs". High fidelity; sizes, spacing and colours are the spec's.

    THE CHANGE IS SEMANTIC, not decorative. Colour showed the BADGE a few
    hours earlier; it now shows the TIER, so the six cards read as one set.
    What tells the badges apart is the icon alone. Everything built this
    morning that keyed colour to a measurement is gone with it — the TONES
    map, the `badge` input, the white hairline ring that existed only because
    a Tidal Blue chip vanished on a Tidal Blue card. No disc is the card's own
    colour any more, so that problem went with the mapping that caused it.

    KEPT AGAINST THE SPEC, on request: the Heroicons. The handoff asks for
    Lucide (`file-text`, `search`, `calendar`, `map-pin`, `sparkles`) — which
    is the same six pictures, and the brand guidelines name Heroicons, so
    there was nothing to gain by switching. Its geometry is unchanged by the
    substitution: both sets are 24-box line icons.

    ALSO AGAINST THE SPEC: Chivo for the progress text and the pill where it
    asks for Montserrat. Same call the hub cards made, for the same reason —
    one body font across the two screens. Both families are loaded in
    variables.scss, so this is a choice, not a limitation.

    All three tier colours were ALREADY TOKENS, exactly:

        Bronze  #F79824  --ion-color-tertiary     midnight on it   7.55
        Silver  #D7D7E6  --rockpool-w4            midnight on it  11.76
        Gold    #FDBD19  --rockpool-gold-tint     midnight on it   9.94

    Geometry, all from the spec: 72-unit box, ring r=33 stroke 4 with round
    caps from 12 o'clock, track rgba(255,255,255,0.18), disc r=28, icon 26
    across at stroke 1.8. Card radius 20, padding 20/12/18. Name Chivo 700
    16px at 14px above; progress text 12px at 4px above; pill 12px/700,
    padding 4px 12px, 12px above. Drawn as one SVG rather than the spec's
    absolutely-positioned ring plus HTML disc — same picture, one element,
    no stacking order to get wrong.

    DECIDED, not overlooked: NO PROGRESS ARC BEFORE THE FIRST TIER. The spec
    sets the ring to transparent for "Not yet" and its only unearned example
    sits at 0%, so a part-way unearned badge was never drawn. Put to the
    client, who chose the spec as written. The cost is real and now has a
    test: someone at 3 of 4 hubs sees the same empty ring as someone at 0 of
    4, and only the progress text separates them.

    TWO MEASURED NOTES, neither fixed, both the client's call:

    1. GOLD AND BRONZE ARE 1.32:1 AGAINST EACH OTHER. Both are Golden Shore
       family and they separate by hue, not lightness — a deutan or protan
       viewer will not reliably tell them apart, and in greyscale they are one
       swatch. This matters more than it used to, because colour is now what
       the design asks to carry the tier. Nothing actually rests on it: the
       pill says the word. But the pill is doing the work, not the colour.

    2. THE "NOT YET" ICON IS 2.99:1 on its disc — the pale tint on a 12% white
       wash, a hair under the 3:1 a non-text graphic wants. One token either
       way clears it: white ink on the same wash is 3.47, or the wash at 0.10
       with the pale ink is 3.06.

    A NEW PARTICIPANT'S GRID IS NOW SIX NEAR-IDENTICAL MUTED CARDS, which is
    what "badges you haven't earned yet are muted" means and was checked
    against the `new` fixture. It is a quieter first visit than the
    colour-per-badge version it replaced. Deliberate, and worth watching once
    real people see it.

    Spec rewritten for tier colours: the two that earn their keep are tier 0
    drawing no arc at 75% progress, and tier 0's disc being a wash rather than
    a colour — the boundary the whole palette turns on, and one a `tier > 0`
    typo would cross silently. Client suite is 50 specs.
