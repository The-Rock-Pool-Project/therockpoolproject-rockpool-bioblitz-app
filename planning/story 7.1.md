Story 7.1 — Hub stats page

Source: Raised 2026-09-10 alongside the gamification work. New `/home/hubs` tab
already scaffolded at src/app/pages/hubs.
Feature: Hubs & Gamification
Tier: Should
Estimate: 16-20h (see breakdown at the end)
Depends on: Hub attribution backfill (below) — the page cannot show anything
until events can be mapped to hubs.
Blocks: None

User story
As a participant, I want to see how my hub is doing — how many events, records
and species it has to its name — so that belonging to a hub means something
beyond a dropdown on the registration form.

As The Rock Pool Project, I want hubs comparable to each other, so hub leads
can see their own activity in context and we can celebrate the active ones.

Description
A page under the new home tab shell showing per-hub totals, rankable against
each other, filterable by period, and searchable for a single hub.

Decided 2026-09-10:

    A hub's stats are the activity that happened AT that hub — the sum of the
    events held there — not the activity of members whose home hub it is. A
    visiting recorder therefore counts toward the host hub. This was chosen
    because it rolls up per-event stats that already exist, and because it
    matches how hubs are talked about (places, not cohorts).

    Filters: time period, rank/compare hubs, and search/pick a single hub.
    A metric toggle was considered and dropped.

THE HARD PART: nothing currently links an event to a hub

    Measured against the live umbrella (project 220230) on 2026-09-10:

        219 child events
          1 has a [rockpool] block at all
          0 declare a `hub:` — the story 5.5 mechanism is unused in practice
        158 have an iNat place_id  (72%)
         61 have no place_id       (28%)

    So the only automatic route is place_id -> `hubs/{id}.inatPlaceId`, which
    `functions/src/onEventJoin.ts` already does (see `findHubByPlaceId`). That
    covers 72% of events.

    For the remaining 61, the hub name is usually in the slug —
    `brpc-beadnell-haven-october-2026`, `brpc-menai-bridge-october-2026` — so
    a normalised match of hub name against slug/title is a workable second
    pass. Anything still unresolved needs a human decision, so the attribution
    must be overridable rather than purely derived.

    CONFIRMED 2026-09-10: `hubs/*.inatPlaceId` is populated, so the 72%
    place_id route holds and the slug fallback only has to cover the 61
    events that carry no place_id at all.

    MEASURED 2026-09-10 by running the real resolver against the live
    umbrella. The 72% figure above was optimistic in two ways:

        Of the 21 distinct place ids, only 10 are named
        "<Place> Big Rock Pool Challenge Hub". The other 11 are ordinary
        iNat places — Cornwall, Falmouth Coast, South West UK Coast, United
        Kingdom — that no hub will claim. HAVING a place_id is not the same
        as RESOLVING. Actual place_id hits: 135 of 219, not 158.

        The slug fallback as originally specified (hub name contained in the
        slug) recovered 4 of the remaining 84. Event slugs use the town
        ("brpc-falmouth-oct-2025", "brpc-plymouth-jan-2025") while hub places
        are beach-named ("Castle Beach", "Mount Batten"), so the two strings
        share nothing. 80 events would have been left unattributed — 37%.

    RESOLVED with `aliases` on the hub doc: an optional `string[]` of other
    names a hub is known by. With plausible aliases (Castle Beach → Falmouth,
    Mount Batten → Plymouth, Menai Bridge → Bangor, Beadnell Haven →
    Newbiggin) the same measurement gives 135 by place_id + 45 by slug, 39
    unattributed. Adding a few aliases is a far smaller job than
    hand-writing 80 `eventHubs` override docs, and it is data the client can
    maintain.

    The remaining ~39 are genuinely ambiguous (`private-event-buzz-testing`,
    `brpc-national-bioblitz-2026`, `community-bioblitz-festival`) and want a
    human decision — hence `source: 'manual'` overrides, which always win.

    FOURTH ROUTE, added 2026-09-10: infer the venue from WHO RECORDED THERE.
    Most people at an event are local, a minority are visiting, so the modal
    home hub of an event's recorders is usually the host. `members/{uid}.hub`
    is a required registration field holding a `hubs/{id}`, and
    `userStats.userId` is that same uid, so the join is direct and the data
    is already loaded by the rebuild — this costs one extra collection read.

    It counts PEOPLE, not observations: one prolific visitor must not outvote
    four locals.

    The premise is sound for a hub's regular monthly events and WRONG for
    national events and festivals, which draw from everywhere. Three gates
    exist to catch the second case:

        >= 4 recorders who declare a home hub  (below that it is noise)
        leader holds > 50% of those            (an outright majority)
        leader beats runner-up by >= 25pp       (spread means no single host)

    A genuinely local event is lopsided (8/1); a national one is spread
    (7/5/4) and fails the share gate. Verified against 10 constructed tallies
    plus the precedence rules — see the notes below.

    THE LIMIT THE GATES CANNOT CATCH, and the name rule that does. A national
    event where ONE hub dominates attendance (10/4/3) clears all three
    statistical gates and would be silently claimed by that hub — no
    threshold separates it from a real local event, because the two are
    identical in the data. The name is the extra signal:

        MULTI_HUB_NAME = /\bnational\b|\bfestival\b|\bcbf\b/i

    matched against slug and title. Measured 2026-09-10: 8 of 219 events
    match, and NONE resolves by place_id today, so the rule costs no
    attribution that currently works.

    It suppresses the PARTICIPANT route ONLY, never the referential ones.
    Excluding these events altogether was considered and rejected: two of the
    eight are a single hub's LEG of the national bioblitz —
    "National BioBlitz event Baiter, Poole Harbour" and
    "...Shore Road Whitley Lake" — which belong to a real hub and should
    still resolve from a place_id, an alias, or a manual override. A blanket
    exclusion would lock them out of attribution permanently.

    Verified against the live umbrella: of the 8 flagged, 7 fall through to
    unattributed and the Whitley Lake leg still resolves via a "Whitley"
    alias; `brpc-national-bioblitz-2026` rejects a 10-vs-2 majority; an
    ordinary event with the same vote still uses it.

    Suppressed votes are REPORTED by the dry run, not dropped silently — if a
    genuinely local event turns up in that list its name is misleading, and
    it wants a manual override.

    HOW WE KNOW WHETHER TO TRUST IT — the backtest. 135 events are attributed
    deterministically by place_id. For each, the rebuild also computes what
    the participant majority WOULD have said, and reports the agreement rate
    plus every disagreement. That is a measured precision estimate for this
    route rather than an assumption, and it costs nothing because all the
    data is already in memory. Read it before trusting the route; a low rate
    means raise the gates or drop it.

    Note this does NOT redefine what a hub's stats mean. The story fixed that
    a hub's figures are the activity that happened AT it, visitors included.
    This uses members' home hubs as evidence about WHERE an event was — a
    different question answered with the same field.

Technical notes

    1. Attribution — new `eventHubs/{slug}` collection

        { hubId, source: 'manual' | 'declared' | 'placeId' | 'slug',
          year, resolvedAt }

        Precedence, highest first: an existing `manual` doc (a human
        decision), a `hub:` in the project's [rockpool] block (an admin's
        explicit statement, and how a mis-attribution gets corrected from
        iNat), place_id, name tokens, then the participant majority. The
        participant route is last because it is the only one that is
        statistical rather than referential — the other three point at a
        hub, this one votes for one. `year` is stored so the
        incremental refresh can bucket by period without refetching the
        umbrella on every sync tick.

        Token matching, not substring: tokens of length >= 5 that are not in a
        stopword list ("big", "rock", "pool", "challenge", "hub", "brpc",
        "beach", "bay", ...), drawn from the hub's name AND its aliases. The
        length floor is where the false positives are — "east" from
        "East Sands" matches "east-beach-hopeman", a different place. When
        two hubs tie on hit count the event is left unattributed: a
        coin-flip between hubs is worse than an honest gap, because the gap
        is counted and shown on the page while a wrong guess is invisible.

        Deliberately NOT a new field on `events/{slug}`. That doc is
        client-writable with a strict `hasOnly` allow-list in firestore.rules
        (lines ~187 and ~194); adding a server-managed key there invites the
        same class of breakage as the userData `login` field did. A separate
        collection also gives a natural home for manual overrides, and
        `source` records how each was decided so the guesses stay auditable.

        Rules: `allow read: if isAuthed(); allow write: if false;` — same
        shape as `admins/`. Server (Admin SDK) and console only.

    2. Rollup — `hubStats/{hubId}`

        Aggregate from the per-event stats that ALREADY exist rather than
        re-reading observations:
            userStats      { userId, eventId, observationCount, potentialScore, actualScore }
            teamStats      { teamId, eventId, observationCount, potentialScore, actualScore }
            taxonomyStats  { eventId, taxonId, count, score, commonName, latinName, imageUrl }

        Shape:

            hubStats/{hubId} {
              hubId, hubName,
              totals: {
                events, observations, species, participants, score,
                topSpecies:    { taxonId, commonName, count, imageUrl } | null,
                rarestSpecies: { taxonId, commonName, score, imageUrl } | null,
              },
              byYear: { '2025': {...same bundle}, '2026': {...} },
              unattributedEvents: number,   // honesty counter
              excludedEvents:     number,   // national/festival, by policy
              updatedAt
            }

        SPECIES HIGHLIGHTS LIVE INSIDE EACH PERIOD'S BUNDLE, not at the
        document root. Added 2026-09-11 with the rarest-find line. A root
        all-time species sitting beside period-filtered totals would quietly
        contradict them — select 2025 and you would read 2025's numbers next
        to an all-time creature. Per-period costs almost nothing because the
        rollup already builds a per-year accumulator with the same taxon map;
        the highlights are just a second reducer over it.

        RAREST is the taxon with the highest score, and that works only
        because `taxonomyStats.score` is the PER-OBSERVATION rarity value
        rather than a running total — see TaxonAggregate in
        functions/src/scoring/types.ts: "Points awarded — the per-obs value,
        identical for every count." If that ever changes to a cumulative
        figure, this silently becomes "most recorded" a second time. Ties
        break toward the LOWER count, since the less-seen of two equally
        rare species is the better story.

        One doc per hub, ~10 hubs, so the whole page is ~10 reads and every
        filter (period, rank, search) is satisfied client-side with no
        further queries. `byYear` is what makes the period filter possible
        without a second collection.

        SPECIES COUNT IS NOT SUMMABLE. The same species recorded at three
        events is one species for the hub. Distinct taxon ids must be unioned
        across the hub's events server-side from `taxonomyStats`, and only
        the resulting count stored. Summing per-event species counts is the
        obvious mistake here and will silently inflate every hub.

    3. Backfill + keeping it fresh

        `rebuildHubStats` callable in functions/src, admin-gated by reusing
        the `admins/{uid}` check written for `forceEventSync` (see
        syncObservations.ts) — same gate, same pattern.

        It walks all events, resolves attribution, writes `eventHubs`, then
        aggregates `hubStats`. Run once to backdate; safe to re-run.

        Batching turned out not to be needed. The rebuild reads `userStats`
        and `taxonomyStats` ONCE each and groups in memory, rather than
        querying per event — a handful of queries in total instead of
        several hundred round trips. 540s / 1GiB. Both write batches stay
        well inside the 500-operation limit (219 attribution docs, ~10 hub
        docs).

        DRY RUN: the callable takes `{ dryRun: true }` and reports the full
        attribution it WOULD write without writing anything. Because
        attribution is partly inferred, being able to READ the mapping
        before committing is the difference between a checkable backfill and
        a guess. Run it dry first, read the unattributed list, add aliases,
        repeat. Driven from the admin panel on the hubs page; the full
        219-row list goes to the browser console.

        Incremental: at the end of `syncSingleEvent`, after
        `recalculateStatsForEvent`, refresh just the affected hub. Cheap, and
        keeps the page live for current events without another scheduler.

    4. Page — src/app/pages/hubs

        Currently a scaffold. Mobile-first, and note the tab bar occupies the
        bottom of the viewport, so nothing may rely on that space.

        REDESIGNED 2026-09-11 after client review: "this is a little too data
        heavy. This is not supposed to be a report for the admin to read. It
        is public facing."

        - Period filter as `ion-segment`, matching the existing pattern on
          event-list (My / Upcoming / Past).
        - Hub search as `ion-searchbar`, same as event-list.
        - ONE CARD PER HUB, in rank order. Header row pairs the rank and hub
          name on the left with the record count right-aligned opposite;
          below it a single supporting line, then two creature lines — "Most spotted · Shore Crab" and "Rarest find ·
          Stalked Jellyfish · 14 pts", each with the species PHOTO in a
          circle. Those two lines are what make a card feel like a place
          rather than a row, and the circle is the brand's own motif — the
          same shape as the bubbles behind it — so the pictures read as part
          of the design rather than thumbnails bolted on.

          CONDENSED 2026-09-11: the headline figure used to sit on its own
          line below the name at 34px, while the header row sat half empty.
          Moving it into the header at 27px took cards from ~290px to ~215px
          — about a third off, so three fit on a phone screen instead of two.

          Within the header, the unit label sits ABOVE the number and the row
          is bottom-aligned. That is not a style choice: the figure block is
          taller than the rank-plus-name block, so aligning to the top put
          the number level with the RANK, leaving the card's two most
          important things — hub name and record count — on different lines.
          Bottom alignment with the unit on top puts them on the same
          baseline (verified: 0px offset on all ten cards, short names and
          two-line names alike).

          Photos come from `taxonomyStats.imageUrl` and need no proxy: an
          <img> requires no CORS header, only canvas readback does (that was
          the share-card problem, see story 6.1). Stored URLs are `square`
          (75px), soft in a 34px circle at 2-3x, so the page swaps in iNat's
          `small` (240px) variant — not `large`, which would pull 1024px
          twenty times over on a phone.

          A taxon with no photo is common enough on iNat to design for: the
          fallback keeps the SAME 34px circular footprint with a dot or
          sparkle inside. A bare icon was tried first and left that row's
          text starting further left than the row above it. A photo that
          404s (deleted or made private after we cached its address) hides
          itself rather than showing a broken-image glyph.
        - The leader gets a feature card on a Midnight Tide ground with the
          headline in Golden Shore.

        WHAT WAS REMOVED and why. The first build ranked hubs with CSS bars,
        and hid a four-metric tile block plus a five-row species table behind
        an accordion. Correct as a dashboard, wrong as a public page — it
        read as something to audit. Gone: the bars, the accordion, the tile
        block, four of the five species rows, and the second footnote
        paragraph.

        THE TRADE: without bars, precise visual comparison between hubs is
        weaker. The rank numeral plus the ordering carries it, which is the
        right call for a page people browse rather than audit. A side benefit
        — the smallest hub (37 records against a leader on 4,820) reads as a
        real card, where as a bar it was a 2% sliver only visible because of
        a minimum-width floor.

        COLOUR AND THE BUBBLE CLUSTER. Each card carries 3-4 scattered
        circles in the brand's boot-screen colours (#00A6FB, #FFC0BF,
        #FDBD19, #4D56F5, #F79824): a large one bleeding off the top-right
        corner to anchor the group, plus smaller ones around it. Size,
        position, count and a second hue are all generated.

        GENERATED, NOT RANDOM. A mulberry32 PRNG seeded from a hash of the
        hub id — never Math.random(). The cards re-render on every filter
        change, and a card that reshuffles its own background reads as a
        rendering bug rather than as decoration. Same reason the accent
        colour is hashed: a hub must never change colour because it moved up
        the ranking, or the colour starts to look like it means something.
        It IS decoration — nothing is read from it and there is no key.

        Iterated against what each version actually looked like on screen:
          1. One fixed 116px circle at 0.22 — read as a blob covering a third
             of the card, not as the brand's motif.
          2. Generated, scattered widely, opacity up to 0.46 — put a 41px
             disc over the middle of a wrapped hub name. Contrast still
             passed comfortably (13:1), but text crossing a solid disc reads
             as broken whatever the numbers say.
          3. Penned into the top-right corner and faint. Safe, and timid.
          4. FINAL, after the client said the circles could cover more of the
             card: 4-6 circles ranging across the WHOLE card and bleeding off
             any edge, two of them large (110-200px). Positions are a
             percentage of the card and refer to the circle's CENTRE, so a
             cluster adapts to cards of different heights and bleeds
             naturally at the edges.

        Opacity runs ~0.18 at 16px down to ~0.07 at 200px — big circles
        fainter, which keeps total ink even between cards and caps how dark
        any overlap can get.

        TINT WEIGHTING. Each colour's opacity is then scaled by its luminance
        gap to the card ground (square-rooted, so the palette is evened out
        rather than flattened). The palette is wildly uneven against #f5f7fb:
        Soft Rose Shell is nearly the card's own colour while the indigo
        #4D56F5 is almost black against it, so one opacity value gave a
        whisper in one case and a solid disc in the other.

        The feature card scales the SAME cluster up rather than defining its
        own, through a --bubble-opacity custom property (an inline opacity
        would win over any rule), so the shape stays the hub's own.

        Two measurement traps worth remembering, both of which produced false
        alarms here: element bounding boxes include padding, so they report
        text overlaps that do not exist; and the bubbles legitimately bleed
        past the card edge under `overflow: hidden`, so they look like
        horizontal overflow unless you check scrollWidth instead.

        CONTRAST. Once circles sit BEHIND text, measuring the ten hubs in the
        fixture is not enough — the layout is seeded per hub id, so a hub we
        have never rendered can land on a worse stack. The bound was computed
        instead: composite the darkest ground the generator can ever produce
        (six stacked indigo at max alpha = #a3a8f8) and check the text
        against that.

        That test failed. The brand grey #535C7D is 6.13:1 on a bare card,
        but 4.10:1 under three stacked circles and 2.98:1 under six. So this
        page overrides --hub-ink-muted to #3b4159 — solved for as the
        LIGHTEST shade on the same hue that still clears 4.5:1 against the
        worst possible ground. It measures 9.36:1 plain, 6.26:1 under three
        circles, 4.55:1 under six. Worst case observed across the live
        fixture afterwards: 7.13:1, up from 4.66:1.

        Other measurements at 375px: Golden Shore on Midnight Tide 7.55:1,
        white on Midnight Tide ~9.2:1 at 0.72 alpha, ink on the card tint
        15.6:1.

        If the palette or the opacity curve changes, RE-RUN that worst-case
        computation rather than eyeballing the fixture — the failure mode is
        a hub nobody has looked at yet.

        TRIED AND REJECTED 2026-09-11: circles at ~80% opacity, for more
        impact. At that strength a circle is a solid shape, not a wash, and
        no text can sit on one — ink on 80% indigo measures 4.47:1, muted
        text 2.69:1, and on the dark feature card white fails over four of
        the five palette colours (as low as 2.28:1). Confining the bold
        circles to crescents hugging the card edges kept it legal, but the
        client's call on seeing it was that it looked worse, not better.
        Reverted to the faint wash. If impact is wanted again, the lever is
        NOT opacity — it is either bigger circles at the same weight, or a
        design where the content sits on its own solid panel above them.
        Golden Shore #F79824 and Ocean Spark #00A6FB are 2.16:1 and 2.61:1
        on WHITE — below even the 3:1 non-text floor — so neither may carry
        text or a fine mark on the page ground. The dark feature card is the
        only place gold is legible, which is why it exists.

        NO CHARTING LIBRARY IS INSTALLED and none is needed — and after the
        redesign there is no chart at all, just numerals and the brand's
        bubble motif.

        Brand: Tidal Blue #2176FF, Ocean Spark #00A6FB, Golden Shore #F79824,
        Soft Rose Shell #FFC0BF. Beware small text on Tidal Blue — white on
        it is 4.12:1, which fails at label sizes (measured 2026-09-10).

    5. Honesty about gaps

        Show `unattributedEvents` somewhere on the page — "12 events not yet
        assigned to a hub". Hiding it makes the totals look authoritative
        when they are partial, and hub leads WILL notice their event missing
        before we do.

Acceptance criteria

    Given a hub with events, when the page loads, then it shows event count,
    observation count, distinct species and score for that hub.
    Given the same species recorded at several of a hub's events, when species
    are counted, then it counts once, not once per event.
    Given the period filter is set to a year, when totals render, then they
    reflect only events in that year.
    Given the hub search, when a name is typed, then the list narrows to
    matching hubs.
    Given events that could not be attributed to any hub, when the page
    renders, then the count of unattributed events is visible.
    Given `rebuildHubStats` is called by a non-admin, then it is rejected
    server-side.
    Given `rebuildHubStats` is run twice, then the second run produces the
    same figures — it is idempotent.
    Given a live event syncs, when its stats are recalculated, then its hub's
    stats reflect the change without a manual rebuild.
    Given `rebuildHubStats` is called with `dryRun`, then it reports the
    attribution and writes nothing.
    Given a hub with an `aliases` entry matching an event's slug, when
    attribution runs, then that event resolves to it with source `slug`.
    Given two hubs match an event's slug equally well, then the event is left
    unattributed rather than assigned to either.
    Given an event whose recorders are mostly from one hub, when nothing else
    attributes it, then it resolves to that hub with source `participants`.
    Given an event whose recorders are spread across hubs, then it is left
    unattributed rather than assigned to the largest group.
    Given an event with both a place_id hub and a confident participant
    majority, then place_id wins and the disagreement (if any) is reported.
    Given an event whose name contains "national", "festival" or "CBF", when
    stats are rolled up, then it counts toward no hub and is reported as
    excluded rather than as unattributed.
    Given such an event can be attributed to a hub, then the attribution is
    still stored on `eventHubs` with `excludedFromStats: true` — the
    knowledge is kept, only the counting is suppressed, so reversing the
    policy is a one-line change.
    Given a live excluded event syncs, then the incremental refresh does not
    pull it into its hub's totals.
    Given a word merely CONTAINS the pattern ("internationale",
    "festivalgoers"), then it is not excluded.
    Given the page at 375px wide, when it renders, then no horizontal scroll
    and nothing is hidden behind the tab bar.
    Given the filter changes the ranking, when cards re-render, then each hub
    keeps its own accent colour — colour follows the hub, never its rank.
    Given a period is selected, when a card renders, then its most-spotted and
    rarest creatures are those of THAT period, not all-time.
    Given two species share the top rarity score, then the one recorded fewer
    times is shown.
    Given a species has a photo, when its card renders, then the photo appears
    in a circle at the `small` iNat variant.
    Given a species has no photo, or its photo 404s, then the circle keeps its
    footprint and shows a mark instead — the row stays aligned with the one
    above it.
    Given a hub with a very long name, when its card renders, then the name
    wraps clear of the bubbles rather than clipping.

Out of scope

    Member-cohort stats ("what my hub's members did elsewhere") — explicitly
    not this story; see the decision above.
    Per-hub maps and pins. `hubs/{id}` has no lat/lng (model:
    src/app/models/member.ts) so a map needs a data change first.
    Badges, streaks and rewards — the `me` tab's territory.
    Backfilling observations for events that were never synced. Many of the
    219 are dormant (see the 5-day grace in syncObservations); this story
    aggregates what exists rather than fetching what does not.

Open questions

    Which aliases do the real hubs need? Answerable only from the live `hubs`
    collection, which is why the dry run exists. Run it, read the
    unattributed list, add aliases, re-run.
    The ~39 that no alias will fix (national events, festivals, test events)
    need `eventHubs/{slug}` docs with `source: 'manual'` set from the
    console. Some of them — national bioblitzes — may genuinely belong to no
    single hub, in which case leaving them unattributed is correct and the
    footnote is the right answer rather than a gap to close.
    Do dormant past events actually have observations stored? If not, some
    hubs will show event counts far higher than their observation counts,
    which needs explaining on the page. The dry run answers this too: compare
    `eventsAttributed` against the hub totals it produces.

Estimate breakdown

    Attribution resolver + eventHubs + rules          3-4h   DONE
    Rollup aggregation (incl. distinct species)       4-5h   DONE
    rebuildHubStats callable + dry run                2-3h   DONE
    Incremental hook into syncSingleEvent             1-2h   DONE
    Page: filters, ranked list, detail                4-5h   DONE
    Verification against real data                    2h     PARTIAL

    Verified: resolver driven against the live umbrella (219 real events),
    including the 8 national/festival events and the two venue-specific
    national legs; exclusion rule driven against 9 cases including
    word-boundary traps; national-window overlap and per-project observation
    counts pulled from live iNat; participant gates and precedence driven
    against 13 constructed cases;
    page rendered and measured at 375px (no overflow, values align to a
    common right edge, tiles 2x2); functions tsc + eslint; ng build + ng
    lint. NOT yet verified: anything requiring Firestore — the real
    attribution hit rate against the actual `hubs` docs, the participant
    agreement rate, the rollup numbers, and the incremental refresh. Those
    need the dry run on staging.

Files

    functions/src/hubStats.ts          resolver, rollup, rebuildHubStats
    functions/src/syncObservations.ts  refreshHubStatsForEvent hook
    functions/src/events.ts            parseEventMeta exported
    functions/src/index.ts             export
    firestore.rules                    eventHubs, hubStats
    src/app/models/hub-stats.ts        HubStats
    src/app/models/member.ts           Hub.inatPlaceId, Hub.aliases
    src/app/services/hub-stats/        HubStatsService
    src/app/pages/hubs/                the page + admin rebuild panel
    src/app/mocks/mock-hub-stats.service.ts   fixture for `npm run start`
    src/app/mocks/mock-data.ts         MOCK_HUB_STATS (shaped to stress the
                                       layout: long name, tiny hub, rank
                                       changes by year, missing species name)
