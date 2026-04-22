Story 1.3 — Tighten Firestore security rules

Source: 14-phase1-estimate.html → Must Have → Row 2: "Firestore security rules. Restrict write access, validate data shapes"
Feature: Production Hardening
Tier: Must
Estimate: 4h
Depends on: None
Blocks: Story 2.1 (Registration needs members/{uid} write rules)

User story
As the product owner, I want Firestore writes restricted to the correct user and validated for shape, so that a malicious client cannot corrupt leaderboard data or inject unexpected fields.

Description
The current firestore.rules is permissive — any authenticated user can write to observations, teams, events, userStats, teamStats, taxonomyStats. Rewrite to owner-only writes with shape validation, plus server-only writes where appropriate.

Technical notes:

    Collections to lock down (current state from codebase):
        userData/{uid} — owner read/write only (iNat tokens live here).
        users/{uid} — owner read/write only.
        users/{uid}/observations/{id} — owner read/write only.
        observations/{id} — authed read, server-only write (writes come from syncObservations Cloud Function). Validate shape on create.
        teams/{teamCode} — authed read, creator write, member append via Cloud Function or transaction.
        events/{slug} — authed read, server-only write for core fields, owner-only write to own participant entry.
        userStats/{id} — authed read, server-only write (written by syncObservations).
        teamStats/{id} — authed read, server-only write.
        taxonomyStats/{id} — authed read, server-only write.
        members/{uid} (new in Story 2.1) — owner create once, owner read, no delete from client.
        eventFeedback/{id} (new in Story 5.2) — owner create once, server-only read.
    Shape validation examples: observations must have taxonId: int, userId: string, eventSlug: string, createdAt: timestamp. Reject extra fields with request.resource.data.keys().hasOnly([...]).
    Admin bypass: use a custom claim admin: true on volunteer/organiser accounts for the verify page; keep the rule request.auth.token.admin == true.
    Add Firebase Emulator rules tests in functions/test/firestore-rules.test.ts covering: anonymous read denied, owner write own data, owner write other's data denied, admin can write event configuration.
    Deploy command unchanged: firebase deploy --only firestore:rules.

Acceptance criteria

    Given the Firebase Emulator with the new rules, when I run the rules test suite, then all tests pass (≥ 15 tests covering positive and negative paths for every collection).
    Given an unauthenticated client, when it attempts any read or write, then every call is rejected with permission-denied.
    Given authenticated user A, when they attempt to write users/{B}, then the request is rejected.
    Given a client with a malformed observation (missing required field, or extra field), when it attempts to write to observations/{id}, then the request is rejected by the shape validator.
    Given the rules deployed to staging, when the live app runs through the golden-path flows (OAuth → event list → join event → team → observations), then no requests fail with permission-denied.
    Given the syncObservations Cloud Function, when it writes to userStats, teamStats, taxonomyStats, then those writes succeed (server identity bypasses rules).

Out of scope

    Role-based access beyond owner/admin (multi-tenant org roles are Phase 3).
    Organiser-only event mutations from the client (Phase 2 admin panel).

Response:

Changed:
  - firestore.rules — full rewrite. Owner+shape validation for userData, users, observations, teams, events, userStats, teamStats,
   taxonomyStats. Default deny fallthrough. Cross-doc get(/userData/$(auth.uid)) for inatId/email checks on teams/events.
  Slicing-based appendedExactly helper prevents list-injection.
  - firebase.json — added emulator config (port 8080, UI off).
  - functions/package.json — added @firebase/rules-unit-testing, firebase@10, firebase-tools, mocha, chai, ts-node, tsx devDeps;
  new test:rules script.
  - functions/.eslintrc.js — ignore /test/**/*.
  - functions/test/firestore-rules.test.ts — new. 34 tests, all pass.

  Verified:
  - npm run test:rules → 34/34 pass (~6s against emulator).
  - npm run lint → 0 errors (14 pre-existing warnings).
  - npm run build → clean.

  Run cmd (Java unlinked on this machine):
  PATH="/usr/local/opt/openjdk/bin:$PATH" npm run test:rules

  Next: manual staging smoke (firebase deploy --only firestore:rules --project staging then golden-path through app). Commit when
  ready.
