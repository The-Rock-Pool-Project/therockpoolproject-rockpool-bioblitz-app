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
