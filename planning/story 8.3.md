Story 8.3 — "How do I earn this?" modal

Source: Call with Ben Holt, 2026-09-24
(docs/transcripts/Call with Ben Holt.vtt).
Feature: Hubs & Gamification
Tier: Could
Estimate: 2-3h
Depends on: None
Blocks: None

User story
As a participant, I want to know what each badge actually takes, so that a
badge I have not earned is a target rather than a mystery.

Description
Ben asked for it directly: "would it be possible to have somewhere in this
section that information, whether it be like a pop-up or something like that,
so if somebody was interested in what they actually need to do?"

A question-mark button on the Achievements header opens a modal listing the
six badges and their three thresholds, with the rules that are not obvious
from a number spelled out.

Design

    The content already exists as data. src/app/models/badges.ts holds, per
    badge: name, `recognises` ("records made", "different crab species"),
    `unit`, `verb` and the three thresholds. The modal renders that list, so
    it CANNOT fall out of step with what the app awards — which is the whole
    reason for building it rather than writing a static help page.

    Three rules do need prose, because no threshold conveys them:

        - Counts are across everything you have recorded with the project,
          not one event.
        - A tier, once earned, is never taken away.
        - Species count once each however often you record them; records
          count every time.

    And two definitions worth stating plainly:

        - Crab Hunter counts true crabs (Brachyura), so hermit crabs and
          squat lobsters do not count.
        - Rare Find counts species scoring 60 or more on the project's 1-100
          rarity scale, and excludes records iNaturalist could not identify
          to species.

    src/app/pages/me/

        - A question-mark ion-button in the header bar, beside the title.
        - An ion-modal, or a component under src/app/components/ if it is
          wanted on a future screen too. Start in the page; move it when a
          second caller appears, as decorative-circles did.
        - Reuse app-badge-mark for each row's glyph so the modal and the grid
          show the same marks.

    OPEN QUESTION, deliberately not answered here: Ben is reviewing the
    thresholds and may send different numbers, and the tier names are still
    unsettled (bronze/silver/gold is a placeholder the client has already
    pushed back on once). Because the modal reads BADGES rather than copying
    it, neither change breaks this story — but there is no point polishing
    the copy until both land.

Acceptance criteria

    Given the achievements page, when the question mark is tapped, then a
    modal lists all six badges with their three thresholds.

    Given a threshold is changed in src/app/models/badges.ts, then the modal
    shows the new value with no other edit.

    Given the modal is open, then it can be dismissed by the close button and
    by the usual swipe/backdrop gesture.

Verification

    ng lint, ng build, and the modal at 390px wide. Check it scrolls rather
    than clipping on a short viewport.
