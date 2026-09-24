Story 7.2 — Hub attribution by place only

Source: Hub Data Visualisation call with Ben, Friday 2026-09-18
(docs/transcripts/The Rock Pool Project_ Hub Data Visualisation call.vtt).
Decisions taken 2026-09-22.
Feature: Hubs & Gamification
Tier: Must — every hub figure and the Wanderer badge depend on it
Estimate: 6-8h (see breakdown at the end)
Depends on: Story 7.1 (replaces its attribution resolver)
Blocks: The staging deploy and badge backfill in the achievements go-live
plan. Badge awards are never revoked, so they must not be backfilled from the
attribution this story replaces.

User story
As The Rock Pool Project, I want an event to count for a hub only when it was
held at that hub's registered iNat location, so hub stats rest on a rule we
can explain in one sentence and correct in iNaturalist, not on inference.

Description
Story 7.1 attributed events to hubs through five routes, most of them
inferred: an event-declared hub, a manual Firestore override, the event's iNat
place, a hub-name match against the slug and title (plus per-hub `aliases`),
and the home hubs of the people who recorded there. It also excluded any event
whose name looked national or festival.

On the call Ben set a simpler rule: hubs have a location code in iNat, records
at that location count, and events without one simply don't. Pilot hubs are
not shown. This story replaces the resolver with that rule.

Decided 2026-09-22:

    1. EVENT'S PLACE. An event belongs to a hub when its iNat project's place
       equals the hub's `inatPlaceId`, and all of its records count for that
       hub. Considered and rejected: attributing each observation by its own
       `place_ids`. Closer to Ben's wording, but it needs every observation
       re-synced and changes the rollup's shape; the event rule is mostly
       deletion.

    2. NO NAME RULE. National, festival and CBF events are treated like any
       other. A hub leg of the national that carries the hub's place counts.
       This reverses the exclusion decided under 7.1. The reason for that
       exclusion was that inference could hand a national event to whichever
       hub sent the most people; with inference gone, so is the risk. The
       name rule was also inconsistent in practice: it excluded 278 records
       from two honestly named hub legs while 741 records from seven
       same-weekend, ordinarily named events counted.

    3. NO OVERRIDES. The `manual` eventHubs override and the `declared` route
       are removed. An event with no place, or the wrong one, is fixed by
       setting the place on its iNat project; the next rebuild picks it up.
       iNat is the single source of truth.

    4. ONE PLACE PER HUB. `inatPlaceId` stays a single id. A hub whose events
       use more than one iNat place keeps only the one configured; the others
       appear in the dry run's unclaimed-places list, and the fix is to
       re-point those projects in iNat.

    5. PILOT HUBS GET NO PLACE ID. Nothing new is built. A pilot hub's events
       stay unattributed; on promotion to a full hub, set `inatPlaceId` and
       rebuild, and its history appears. Accepted trade-off: in the dry run a
       pilot's place looks the same as a full hub not yet configured.

Design

    RESOLVER — functions/src/hubStats.ts

    `resolveHubForEvent(event, hubs)` returns a hub when the event has a
    place and EXACTLY ONE hub carries that `inatPlaceId`. Otherwise null.

    Two hubs sharing a place id is a configuration error. It resolves to
    null and is reported, never settled by picking one: a wrong attribution
    is invisible on the page, a gap is counted and shown.

    `inatPlaceId` is read through `toPlaceId`, which accepts a number or a
    numeric string. The field is typed in by hand in the Firebase console,
    where "12345" is easily saved as a string; a strict comparison would then
    never match and the hub would silently get nothing. (Added 2026-09-22
    during the build.)

    Deleted: the `declared`, `manual`, `slug` and `participants` routes;
    `tokenise`, `matchTokens` and MIN_MATCH_TOKEN; the participant verdict,
    its thresholds and backtest; `looksMultiHub` and MULTI_HUB_NAME;
    `excludedFromStats`; `HubSource` and `bySource`, since only one source
    remains.

    REBUILD WRITES — `rebuildHubStats`

    Attributed event: `eventHubs/{slug}` is SET WHOLE, not merged, as
    `{ hubId, year, resolvedAt }`. Merging would leave fields from the old
    model behind.

    Any `eventHubs` doc not in the new attribution is DELETED — an event that
    lost its hub, or one no longer in the umbrella at all. Today the rebuild
    `continue`s past an unresolved event and leaves its previous doc in place.
    Under decision 3 that matters beyond old data: if an event's place is
    removed in iNat, it must actually leave the hub, or the per-sync refresh
    and the Wanderer badge keep crediting it. (Events that left the umbrella
    added 2026-09-22 during the build.)

    Hub with no attributed events: its `hubStats` doc is written as zeroes,
    not left holding previous totals.

    `hubStats` docs are SET WHOLE, not merged. Firestore merges nested maps
    key by key, so under `merge: true` a hub that lost all its 2025 events
    kept its old `byYear['2025']` bucket. A full rebuild owns the whole
    document. (Found and added 2026-09-22 during the build.)

    All writes are committed in chunks of 450, under Firestore's 500-operation
    batch cap. The umbrella only grows. (Added 2026-09-22 during the build.)

    `excludedEvents` is no longer written to `hubStats`.

    DRY RUN REPORT

    Unattributed events are reported in three groups, each with its fix:

        noPlace         the iNat project has no place   -> set it in iNat
        unclaimedPlace  a place no hub carries          -> a hub's place to
                                                           add, or a pilot
        conflict        a place carried by two hubs     -> config error

    `unclaimedPlaces` (place id, name, event count) stays: it is the worklist
    for setting `inatPlaceId`. `participantCheck`, `excluded` and `bySource`
    are removed.

    SYNC — `refreshHubStatsForEvent`

    Drops both `excludedFromStats` checks. No other change: it already reads
    `eventHubs`, so a deleted doc means the event contributes to no hub.

    BADGES — Wanderer counts distinct hubs from `eventHubs`; the deletions
    above are what make it correct. functions/src/badges.ts also checked
    `excludedFromStats` in two places; those checks are removed, as the field
    no longer exists. (Originally specced as "no code change"; corrected
    2026-09-22 during the build.)

    CLIENT

        src/app/models/hub-stats.ts   drop `excludedEvents`; reshape
                                      RebuildHubStatsResult to the report
                                      above
        src/app/models/member.ts      drop `aliases` from Hub. Existing hub
                                      docs may still carry the field;
                                      harmless, not cleaned up
        src/app/pages/hubs/           remove the "excluded as
                                      national/festival" footnote; admin
                                      panel text drops aliases and participant
                                      agreement and shows the three groups
        src/app/mocks/                follow the model changes

    OUT OF SCOPE

    `findHubByPlaceId` in functions/src/onEventJoin.ts is the join flow, not
    stats attribution, and is left as is.

Acceptance criteria

    Given an event whose place is one hub's `inatPlaceId`, when the rebuild
    runs, then the event and all its records count for that hub.

    Given an event whose name contains "national" and whose place is a hub's
    `inatPlaceId`, then it counts for that hub like any other event.

    Given an event with no place, then it counts for no hub and appears in
    the dry run under noPlace.

    Given an event whose place no hub carries, then it counts for no hub and
    its place appears in unclaimedPlaces.

    Given two hubs carrying the same `inatPlaceId`, then events at that place
    count for neither and appear under conflict.

    Given an event previously attributed to a hub that no longer resolves,
    when the rebuild runs, then its `eventHubs` doc is deleted and the hub's
    totals no longer include it.

    Given a hub left with no attributed events, then its `hubStats` doc shows
    zeroes rather than its previous totals.

    Given a dry run, then nothing in Firestore changes.

Tests

    New file functions/test/hubStats.test.ts (there are no resolver tests
    today), wired into `npm test`. No Firestore emulator: it needs Java and
    is not part of the everyday run (decided 2026-09-22).

    To make that possible, the rebuild's decisions live in a pure function,
    `planHubRebuild`, which takes hubs, events, existing eventHubs ids and
    the stats rows, and returns the attribution, the docs to delete, each
    hub's totals and the report. `rebuildAllHubStats` does the reads, calls
    it, and performs the writes it describes. Every acceptance criterion is
    tested against `planHubRebuild`, including the delete and zeroing cases.

    Not covered by a test: that the writes are whole-document sets rather
    than merges. That is a property of three `set` calls, checked in review.

Rollout

    1. Set `inatPlaceId` on each FULL hub. Pilot hubs get none (decision 5).
       The client defers console work to Buzz, so this is ours.
    2. Dry run. Read the three groups; resolve conflicts; add any missing
       full-hub places from unclaimedPlaces.
    3. Real rebuild.
    4. Only then the badge dry run and backfill (achievements go-live plan,
       step 5).

    Expect hub totals to fall: every event previously attributed by name or
    by home-hub majority loses its hub, and the ~60 events with no iNat place
    are out. Hub legs of the national carrying the hub's place come in.

Estimate breakdown

    Resolver rewrite and deletions                        1.5-2h
    Rebuild writes: whole-doc set, delete, zeroing        1-1.5h
    Dry run report reshape                                0.5h
    Client model, hubs page and admin panel, mocks        1-1.5h
    Tests, including emulator paths                       1.5-2h
    Dry run and config with the real umbrella             0.5h
