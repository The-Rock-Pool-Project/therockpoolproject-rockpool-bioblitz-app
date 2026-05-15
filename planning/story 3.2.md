Story 3.2 — Children count on event join

Source: 14-phase1-estimate.html → Must Have → Row 8: "Extra participants. Children count on event join for funder reporting"
Feature: Event Participation & Rate Safety
Tier: Must
Estimate: 2h
Depends on: None
Blocks: None

User story
As a funder-reporting organiser, I want each participant to declare how many children they're bringing to the event, so that I can report total head-count (adults + children) accurately.

Description
Small additive change to the event-join flow. Add a numeric input ("How many children are coming with you?") before the "Join the Game" confirmation.

Technical notes:

    UI change in src/app/pages/event-info/event-info.page.ts/.html — add an IonInput with type="number", min="0", max="20", default value 0.
    Data model change in EventService.addToEvent(...):
        Current shape writes to events/{slug}.members[] (array of emails) and events/{slug}.inatIds[].
        Add a parallel map events/{slug}.participants: { [uid]: { email, childrenCount, joinedAt } }. Writes happen in the same transaction as the existing members/inatIds array appends so there is no partial-write state.
    Backfill: no migration needed for existing events (missing = 0). New field is additive.
    No UI consumer yet — this data is read by the funder-report query (Phase 2). In Phase 1 the data just needs to be captured.

Acceptance criteria

    Given the event-info page, when a user taps "Join the Game", then a children-count input appears before the final confirmation.
    Given the input, when I enter a negative number or a value > 20, then the submit button is disabled with an inline validation message.
    Given I enter 0 (the default) and confirm, when the join completes, then events/{slug}.participants[uid].childrenCount equals 0.
    Given I enter 3 and confirm, when the join completes, then the stored value equals 3 and the user's email still appears in the existing members array (no regression).
    Given Firestore rules, when a user writes their own participant entry, then it succeeds; writes to other users' entries are rejected.

Out of scope

    The funder report itself (Phase 2).
    Editing the children count after joining (Phase 2 profile).
