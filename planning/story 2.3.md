Story 2.3 — Hub-specific event join confirmation email

Source: 14-phase1-estimate.html → Must Have → Row 9: "Event join confirmation email. Hub-specific confirmation via MailerLite"
Feature: Member Onboarding & Communications
Tier: Must
Estimate: 2h
Depends on: Story 2.2 (MailerLite module), Story 2.1 (member record with hub)
Blocks: None

User story
As a participant, I want a confirmation email with my event details as soon as I join, so that I know what to bring, where to meet, and who to contact.

Description
Small story that leverages the MailerLite module from Story 2.2. Triggered when a user joins an event; picks a hub-specific template and sends via MailerLite.

Technical notes:

    Create Cloud Function onEventJoin — Firestore trigger on writes to events/{slug} where the members array grows (use a before/after comparison).
    For each new participant:
        Load the participant's members/{uid} doc to get their hub.
        Use a mapping hub → MailerLite automation ID in config/mailerlite.hubAutomations (client to provide).
        Trigger the hub-specific automation for this subscriber (or send via the "assign to single-use group" pattern if direct automation trigger isn't exposed in API).
    Fire-and-forget error handling — same pattern as Story 2.2.
    Flag in the story body: if MailerLite API does not expose direct "trigger automation for subscriber" the rotation pattern from 2.2 applies here too. Developer to confirm with MailerLite docs.

Acceptance criteria

    Given a user joins an event via EventService.addToEvent(...), when the onEventJoin function fires, then the participant receives a confirmation email within 30 seconds.
    Given two participants from different hubs join the same event, when they check their inbox, then each receives the template mapped to their own hub.
    Given MailerLite is unreachable, when a user joins an event, then the event join succeeds and the error is logged without blocking the UI.
    Given the email is opened, when the participant reads it, then it contains event name, start date/time, location, and hub-specific meeting-point details.

Out of scope

    Designing the MailerLite templates themselves (client task).
    Reminder emails the day before the event (Phase 2).
