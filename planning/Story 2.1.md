Story 2.1 — RPP member registration form and post-OAuth gate

Source: 14-phase1-estimate.html → Must Have → Row 4: "RPP member registration. Form (name, postcode, hub, T&Cs), post-OAuth gate, Firestore storage"
Feature: Member Onboarding & Communications
Tier: Must
Estimate: 12h
Depends on: Story 1.3 (Firestore rules must allow members/{uid} owner-create)
Blocks: Story 2.2 (MailerLite sync triggered by member creation), Story 2.4 (Pre-fill runs on this form)

User story
As The Rock Pool Project, I want every app user registered as an RPP member with their name, postcode, hub, and T&Cs consent stored, so that we comply with GDPR and can plan hub-specific communications.

Description
Today, OAuth success routes the user straight to /event-list with no registration step. Add a post-OAuth gate: if a members/{uid} document does not exist in Firestore, redirect the user to a /register route and block onward navigation until they complete the form.

Technical notes:

    Form fields (all required unless noted):
        First name (text, 1-50 chars)
        Last name (text, 1-50 chars)
        Postcode (text, validated against UK regex — /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i)
        Home hub (dropdown, sourced from a hubs/ Firestore collection — client to seed or provide a hardcoded constant; confirm with client before dev)
        T&Cs acceptance (checkbox, required before submit)
    Storage — write members/{uid} document:

    {
      firstName: string,
      lastName: string,
      email: string,     // copied from iNat profile
      postcode: string,  // uppercased, trimmed
      hub: string,       // slug or ID from hubs collection
      tncsAcceptedAt: Timestamp,
      createdAt: Timestamp,
      inatUserId: number,
    }

    Implementation path:
        New component: src/app/pages/register/register.page.ts + .html + .scss, module lazy-loaded.
        New service: src/app/services/member/member.service.ts with hasMemberRecord(uid), createMemberRecord(data).
        New guard: src/app/guards/member-guard.ts → checks hasMemberRecord(), redirects to /register if false. Apply to the /event-list and /event/** routes.
        Hubs: either (a) Firestore collection hubs/ with { id, name, displayOrder } seeded by client, or (b) hardcoded constant in src/app/data/hubs.ts. Blocker: confirm with client which option by the start of this story.
    GDPR: no delete from client. Account deletion (via Cloud Function deleteAccount) anonymises by replacing names with [deleted] but keeps the postcode/hub for statutory record.

Acceptance criteria

    Given a new user signs in with iNaturalist for the first time, when OAuth redirects back, then they land on /register — not /event-list.
    Given a user is on the registration form, when they submit with all fields valid and T&Cs ticked, then a members/{uid} document is created with the correct schema and they are routed to /event-list.
    Given a returning user with an existing members/{uid} document, when they sign in, then the form is skipped and they land directly on /event-list.
    Given the form, when I submit with an invalid postcode, then an inline error appears and submit is blocked.
    Given the form, when the T&Cs checkbox is unticked, then the submit button is disabled.
    Given Firestore security rules, when a user tries to write someone else's members/{uid} doc, then the write is rejected.
    Given a manual attempt to navigate to /event-list before registration, when I type the URL, then the member guard redirects me to /register.
    Given an organiser who anonymises an account via the delete Cloud Function, when I inspect the Firestore record, then the name fields read [deleted] but postcode and hub remain.

Out of scope

    "Edit my details" page for existing members (Phase 2 profile management).
    Postcode-to-hub suggestion based on location (Phase 2 nice-to-have).
