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

        - Crab Hunter counts true crabs (Brachyura) AND Anomura, so hermit
          crabs, squat lobsters and porcelain crabs DO count. It is species
          level only: a record left at genus does not count.
        - Rare Find counts species scoring 50 or more on the project's 1-100
          rarity scale, and excludes records iNaturalist could not identify
          to species.

    CORRECTED 2026-10-06. Both of the above said the opposite when this
    story was written against the September rules: Brachyura only, and a bar
    of 60. Ben's "BRPC Badge levels" (2026-10-05) added Anomura — nine of its
    27 crab species are Anomura — and the client set the bar to 50. The copy
    now lives in `howScored` on each badge in src/app/models/badges.ts, with
    specs asserting both of these facts, so the two cannot drift again.

    src/app/pages/me/

        - A question-mark ion-button in the header bar, beside the title.
        - An ion-modal, or a component under src/app/components/ if it is
          wanted on a future screen too. Start in the page; move it when a
          second caller appears, as decorative-circles did.
        - Reuse app-badge-mark for each row's glyph so the modal and the grid
          show the same marks.

    BUILT DIFFERENTLY, 2026-10-06. The client asked for one modal PER BADGE,
    opened by tapping its card, showing bronze/silver/gold in a row — not a
    single sheet listing all six behind a question mark. So:

        - src/app/pages/badge-detail/ is a modal page of its own, presented
          with componentProps from the card that was tapped.
        - The badge card is now a <button>; there is no header help button.
        - The tier row passes the mark `tier: 0` for a step not yet reached,
          which is how three states render without BadgeMarkComponent
          learning anything new.
        - The row sits on a Tidal Blue panel because the mark's track and
          unearned disc are translucent white and vanish on a light ground.

    OPEN QUESTION, now closed: Ben's thresholds landed on 2026-10-05 and the
    client kept bronze/silver/gold on 2026-10-06, so the copy was safe to
    write.

Acceptance criteria

    Given the achievements page, when a badge card is tapped, then a modal
    shows that badge's three thresholds as a bronze/silver/gold row, with the
    tiers already earned distinguished from those not.

    Given a threshold is changed in src/app/models/badges.ts, then the modal
    shows the new value with no other edit.

    Given the modal is open, then it can be dismissed by the close button and
    by the usual swipe/backdrop gesture.

Verification

    ng lint, ng build, and the modal at 390px wide. Check it scrolls rather
    than clipping on a short viewport.
