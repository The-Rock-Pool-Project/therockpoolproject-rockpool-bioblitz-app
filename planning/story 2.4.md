Story 2.4 — Registration form pre-fill from MailerLite

Source: 14-phase1-estimate.html → Could Have → Row 2: "Registration form pre-fill. Pre-fill from existing MailerLite subscriber data"
Feature: Member Onboarding & Communications
Tier: Could
Estimate: 8h
Depends on: Story 2.1 (Registration form), Story 2.2 (findSubscriber helper)
Blocks: None

User story
As a returning user who already has a MailerLite subscription, I want the registration form pre-filled with my known details, so that I don't re-type information already held by RPP.

Description
On /register page load, look up the current user's email in MailerLite and pre-fill matching fields. Show a friendly banner confirming the source, let the user correct anything, and fall back to a blank form if lookup fails.

Technical notes:

    New Cloud Function lookupSubscriberByEmail — HTTPS callable, accepts the authenticated user's email from the token (don't trust client-supplied email). Calls findSubscriber(email) and returns { firstName, lastName, postcode, hub } if matched, or null.
    In register.page.ts, on ngOnInit:
        Call the callable function.
        If a match, pre-fill form controls and show an IonNote: "We found your details from your Rock Pool Project subscription. Check them and update if needed."
        If no match or error, show an empty form silently.
    Timeout the lookup at 2 seconds; show the empty form if lookup is slow so registration isn't blocked.
    Field mapping: MailerLite name → firstName, last_name → lastName, home_hub → hub, z_i_p → postcode.

Acceptance criteria

    Given an authenticated user whose email exists in MailerLite, when they reach /register, then the form fields are pre-filled with their MailerLite values and the confirmation banner shows.
    Given the lookup takes >2 seconds, when the form loads, then the form shows empty and the user can continue without delay.
    Given MailerLite returns a 404 (no subscriber), when the form loads, then the form shows empty with no error UI.
    Given a user edits a pre-filled field before submitting, when they submit, then the edited value is written to Firestore (not the original MailerLite value).
    Given a malicious client tries to look up someone else's email, when they call the function with an attacker-supplied email, then the function ignores it and uses the token's email instead.

Out of scope

    Writing back corrections to MailerLite at form submit (Story 2.2's onMemberRegistration already upserts).
    Offering to merge multiple matching subscribers (edge case out of scope)
