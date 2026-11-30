## Story 2.2 — MailerLite subscriber sync and group assignment

**Source:** `14-phase1-estimate.html` → Must Have → Row 5: "MailerLite integration. Subscriber upsert, group assignment, five-automation workaround for follow-ups"
**Feature:** Member Onboarding & Communications
**Tier:** Must
**Estimate:** 8h
**Depends on:** Story 2.1 (member document triggers the sync)
**Blocks:** Story 2.3 (Event join email uses this module), Story 2.4 (Pre-fill uses `findSubscriber`)

**User story**
As The Rock Pool Project, I want every new RPP member synced to MailerLite and placed in the welcome group, so that they receive the welcome sequence and remain reachable for follow-ups.

**Description**
Greenfield integration. Implement three Cloud Functions plus a shared MailerLite module. All API calls happen server-side with the API key stored as a Firebase secret.

Technical notes:
- Install in `functions/`: add MailerLite API client via plain `fetch` (no package needed; connect.mailerlite.com v2 API).
- Create `functions/src/services/mailerlite.ts` with helpers:
  - `upsertSubscriber(email, fields)` → `POST /api/subscribers`
  - `findSubscriber(email)` → `GET /api/subscribers/{email}`
  - `assignToGroup(subscriberId, groupId)` → `POST /api/groups/{group_id}/subscribers`
  - `unassignFromGroup(subscriberId, groupId)` → `DELETE /api/groups/{group_id}/subscribers/{subscriber_id}`
- Authentication: `Authorization: Bearer {MAILERLITE_API_KEY}`.
- Create Cloud Functions:
  - `onMemberRegistration` — Firestore trigger on `members/{uid}` create. Calls `upsertSubscriber` with `{ email, fields: { name: firstName, last_name: lastName, home_hub: hub, z_i_p: postcode } }`, then `assignToGroup(subscriberId, '166974912524715765')` for the Members group. Fire-and-forget (catch + log errors; do not re-throw).
  - `triggerPostEventFollowUp` — scheduled daily (e.g., `0 9 * * *`). Finds events where `endDate + 4 days < now` and `followUpEmailSent !== true`. For each participant, `findSubscriber(email)` → `unassignFromGroup(id, '176396691452200328')` → wait 1 second → `assignToGroup(id, '176396691452200328')`. Sets `followUpEmailSent: true` on the event. Use the five-automation rotation (see below) to avoid the 24-hour cooldown.
- **Five-automation rotation (critical scope item from `13-mailerlite-integration.html`):** MailerLite has a 24-hour cooldown per automation per subscriber. The R Shiny app worked around this by maintaining five automations and rotating between them. Replicate by:
  - Storing five follow-up group IDs in a new Firestore doc `config/mailerlite` (client to provide IDs).
  - Tracking on each event `followUpAutomationIndex: 0-4` (or on a per-subscriber log).
  - Cycling the index so the same automation isn't reused within 24h.
  - Document clearly in code comments — this is a known workaround scheduled for removal in Phase 2 when transactional email moves to SMTP/SendGrid.
- Secrets:
  - Store the API key with `firebase functions:secrets:set MAILERLITE_API_KEY`.
  - Reference via `defineSecret('MAILERLITE_API_KEY')` in the function definition.
- Group IDs (from doc, flagged "confirm with client before implementation"):
  - Members: `166974912524715765`
  - Follow-up: `176396691452200328`
  - Five rotation group IDs: client to provide.
- Custom subscriber field keys: `home_hub`, `z_i_p`.

**Acceptance criteria**
- **Given** a new member document is written to `members/{uid}`, **when** the `onMemberRegistration` Cloud Function fires, **then** the subscriber is upserted in MailerLite with the correct email, name fields, and custom fields (`home_hub`, `z_i_p`) within 5 seconds.
- **Given** the upsert succeeds, **when** the function completes, **then** the subscriber is a member of the "Members" group `166974912524715765` and MailerLite's welcome automation has triggered.
- **Given** MailerLite is unreachable or returns 5xx, **when** `onMemberRegistration` runs, **then** the error is logged to Cloud Logging and the function returns success — the primary Firestore write is unaffected.
- **Given** an event ended 5 days ago and `followUpEmailSent` is false, **when** the `triggerPostEventFollowUp` scheduled function runs, **then** every participant is re-assigned to a follow-up group with a ≥1-second delay between API calls, and `followUpEmailSent` is set to true.
  - *Amended 2026-11-16:* "5 days ago" is superseded by "yesterday" at the client's request. `FOLLOW_UP_OFFSET_DAYS` went from 4 to 0; everything else in this criterion still holds. The rotation criterion below is unaffected, because all of a day's events still land in a single daily run.
- **Given** two events end on the same day with shared participants, **when** the follow-up runs, **then** it uses different automations (via the five-group rotation) so no subscriber hits the 24-hour cooldown.
- **Given** the MailerLite API key, **when** I grep the repo, **then** it appears only via `process.env.MAILERLITE_API_KEY` or `defineSecret` — never committed in plain text.
- **Given** the Firebase Emulator with a mocked MailerLite endpoint, **when** I run the unit tests, **then** all three functions pass happy-path and failure-path tests.

**Out of scope**
- Event-join confirmation email (separate Story 2.3).
- Migrating off MailerLite to SMTP (Phase 2).
- Retry of failed syncs (Phase 2 — Phase 1 is fire-and-forget with logs).
