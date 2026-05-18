Story 5.5 — Parse admin event metadata from the iNaturalist project description

Source: Newly raised 2026-05-18 — not in the original Phase 1 estimate. Restores
event data points the legacy Webflow source provided that iNaturalist does not.
Feature: Events & Scheduling
Tier: Should
Estimate: 6h
Depends on: None
Blocks: None

User story
As an event organiser, I want to declare structured event details — live start
and finish, verification deadline, meeting point and other notes — inside the
iNaturalist project description, so that the app shows accurate timings and
useful information that iNaturalist's own fields cannot express.

As a field participant, I want the "Time remaining" countdown to reflect the
actual live event, not the multi-day iNaturalist observation window.

Description
Events are sourced from the iNaturalist umbrella project. iNat exposes only the
observation date range d1/d2. d2 covers the live event PLUS the post-event
verification/identification period, so EventService.endTime (fed by d2) drives
a countdown that shows ~12 days instead of the ~90-minute live event. iNat has
no separate "live event end"; the previous Webflow data source did.

Add a structured metadata block that the organiser writes inside the iNat
project description. The app parses recognised fields and strips the block from
the user-visible description. When the block or a field is absent, the app
falls back to current behaviour — no regression for existing events.

Technical notes:

    Metadata block format — a fenced, key:value block in the iNat project
    description:

        [rockpool]
        live-start: 2026-05-18T10:00
        live-end: 2026-05-18T11:30
        verify-end: 2026-05-25
        meeting-point: Car park at Wembury Beach
        contact: cornwall@therockpoolproject.co.uk
        bring: Wellies, a coat, a fully charged phone
        [/rockpool]

        - Wrapped in [rockpool]...[/rockpool] markers — unambiguous, easy to strip.
        - One `key: value` per line. Unknown keys are ignored (forward-compatible).
        - Datetimes are ISO 8601; a naive datetime (no offset) is interpreted as
          Europe/London. A date-only value (verify-end) resolves to end of day.

    Parse server-side in functions/src/events.ts. Add a parseEventMeta(description)
    helper returning { meta, cleanedDescription }. toAppEvent uses it: recognised
    fields populate new AppEvent fields; description is set to cleanedDescription
    (block removed). One parse, consistent, keeps the client simple.

    Extend the AppEvent model (src/app/models/event-domain.ts and the matching
    type in functions/src/events.ts) with optional fields: liveStartsAt,
    liveEndsAt, verifyEndsAt, meetingPoint, contact, bring. Keep startsAt/endsAt
    (raw iNat d1/d2) — still used by syncObservations windows and the recent-event
    filter.

    EventService date getters (src/app/services/event/event.service.ts):
        startTime / endTime prefer liveStartsAt / liveEndsAt, then fall back to
        startsAt / endsAt, then the existing 90-minute default.
        obsEndTime prefers verifyEndsAt, falling back to the current
        start + 4 days guess.

    The observations-page countdown then naturally tracks the live window. While
    here, make observations.page read the event timing after currentEvent is
    resolved (it currently reads endTime once in ngOnInit, before the event may
    be loaded — a secondary cause of a bad countdown).

    event-info page renders meetingPoint / bring / contact when present.

Acceptance criteria

    Given an iNat project description with a [rockpool] block containing
    live-start/live-end, when the event loads, then the observations-page
    countdown counts down to live-end, not iNat d2.
    Given the block is present, when the event description renders on event-info,
    then the [rockpool]...[/rockpool] block is not visible — only readable text.
    Given an event with no block, or a missing field, when it loads, then timings
    fall back to current behaviour with no regression.
    Given verify-end is set, when the observation-submission window is evaluated,
    then it uses verify-end instead of the hardcoded start + 4 days.
    Given meeting-point / bring / contact are set, when event-info renders, then
    those details are shown.
    Given malformed lines or unknown keys in the block, when parsed, then they are
    ignored and recognised fields still apply (no crash).
    Given an organiser updates the block on iNat, when getEvents next runs, then
    the new values are reflected.

Out of scope

    An in-app admin UI for editing the block — organisers edit the iNat project
    description directly.
    Per-hub meeting points (Story 2.3 territory).
    A timezone picker — naive datetimes are assumed Europe/London.
