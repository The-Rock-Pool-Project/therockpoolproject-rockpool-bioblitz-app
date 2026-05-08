# Firebase Functions — Rockpool Bioblitz

## Overview

| Function | Trigger | Purpose |
|----------|---------|---------|
| **getINatToken** | Callable (HTTPS) | Exchange iNaturalist OAuth code for access token |
| **createCustomToken** | Callable (HTTPS) | Create Firebase custom token for a given UID |
| **getEvents** | Callable (HTTPS) | Return upcoming Bioblitz events from Webflow CMS |
| **syncObservations** | Scheduled (every 1 min) | Sync iNaturalist observations into Firestore and recompute stats |
| **sendFinalResults** | Scheduled (daily 01:00 UTC) | Email final Bioblitz results and CSV for events that ended 4 days ago |
| **deleteAccount** | Callable (HTTPS) | Anonymize user data and delete Firebase Auth account |
| **onMemberRegistration** | Firestore `onCreate` `members/{uid}` | Sync new RPP member to MailerLite and assign to Members welcome group |
| **triggerPostEventFollowUp** | Scheduled (daily 09:00 UTC) | Re-trigger MailerLite follow-up automation for events that ended 4 days ago, rotating across 5 groups |

All callable functions run in **europe-west2**; scheduled functions use **UTC**.

---

## getINatToken

**Overview:** Callable function that exchanges an iNaturalist OAuth authorization code for an access token so the app can act on behalf of the user on iNaturalist.

**Process:**

1. Client calls the function with `data.code` (OAuth authorization code from iNaturalist redirect).
2. Function builds a token request with `INAT_APP_ID`, `INAT_SECRET`, `INAT_REDIRECT_URI`, and `grant_type: "authorization_code"`.
3. Sends `POST` to `https://www.inaturalist.org/oauth/token` with JSON body.
4. Returns the JSON response (access token, refresh token, etc.) to the client.

**Secrets / env:** Uses `INAT_APP_ID`, `INAT_SECRET`, `INAT_REDIRECT_URI` (not declared in `secrets` in code; ensure they are set in the environment).

---

## createCustomToken

**Overview:** Callable function that creates a Firebase Auth custom token for a given UID. Used to sign in (or link) a user in Firebase after iNaturalist OAuth.

**Process:**

1. Client calls with `data.uid` (Firebase UID to sign in as).
2. `getAuth().createCustomToken(request.data.uid)` is called.
3. The custom token string is returned to the client.
4. Client uses it with `signInWithCustomToken()` (or equivalent) to establish the Firebase session.

**Note:** No auth check in the function; restrict who can call it (e.g. backend or trusted client only) to avoid abuse.

---

## getEvents

**Overview:** Callable function that returns Bioblitz events from Webflow CMS, filtered to real Bioblitzes and (in prod) non-test, upcoming or recent events.

**Process:**

- Requires an authenticated user (`request.auth`); otherwise throws `failed-precondition`.
- Uses `WEBFLOW_ACCESS_TOKEN` to create a Webflow client and call `listItemsLive` on collection `6761e748382f7a483dc6c354`.
- Filters items where:
    - `this-is-not-a-bioblitz` is false,
    - In prod, `test-event` is false,
    - In prod, event date is after 14 Sept 2025; in non-prod, all past dates allowed.
- Returns the filtered items array to the client.

**Secrets:** `WEBFLOW_ACCESS_TOKEN`.

---

## syncObservations

**Overview:** Scheduled function that runs **every 1 minute**. For “recent” Bioblitz events (within the last 4 days), it performs a **full sync** of iNaturalist project observations into Firestore, then recalculates user, team, and taxonomy stats.

**Process:**

- **Fetch recent events**  
   Call Webflow CMS. Keep events where the blitz start time is between “4 days ago at midnight” and now, exclude non-bioblitz and (in prod) test events.
- **For each event:**  
    - **Time window:** From event’s “exact start” to start + 90 minutes.  
    - **Full sync:** Fetch **all** observations from iNaturalist for that project and time window (paginated, no `updated_since`).  
    - **Process observations:**  
       - Match observer to event teams (by iNat login); skip observations whose user is not in any event team.  
       - For each observation: resolve UK count from `uk_score.json`, compute score (1–10), set `actualScore` only if `quality_grade === "research"`.  
       - Upsert into `observations` (by iNat observation id); delete Firestore observations that no longer exist in the current iNat result set.  
   - **Recalculate stats:**  
       - From all observations for the event, aggregate: `userStats` (per user: observation count, potential/actual score), `teamStats` (per team), `taxonomyStats` (per taxon: count, score, names, image).  
       - Write/update `userStats`, `teamStats`, `taxonomyStats`; remove `taxonomyStats` for taxa no longer present.
- Batched Firestore writes (e.g. 500 ops per batch) for observations and stats.

**Secrets:** `WEBFLOW_ACCESS_TOKEN`.  
**Assets:** `assets/uk_score.json` for UK observation counts used in scoring.

---

## sendFinalResults

**Overview:** Scheduled function that runs **daily at 01:00 UTC**. It finds events whose date falls on “today minus 4 days,” computes winners and attendee stats, then queues an email (via Firestore `mail` collection) with an HTML summary and CSV attachment.

**Process:**

- **Date range:** Target date = 4 days ago (UTC, start of day). Query `events` where `date` is in that calendar day.
- **For each event:**  
    - Load `userStats`, `teamStats`, and `teams` for the event.  
    - **Top performers:** Team and user with highest `actualScore` (and score &gt; 0).  
    - **Attendee CSV:** For each event member email, resolve `userData` (uid, inat_user_id), `users` (team for this event), and merge with `userStats`; output rows (userId, email, inatUserId, teamId, teamName, observationCount, potentialScore, actualScore).  
    - **Winner emails:** Resolve email(s) for the winning team (users in that team) and for the top user.  
    - **Report:** Build HTML with event name, winning team (name, score, emails), winning individual (userId, score, email), and a note about the CSV.  
    - **Send:** Add a document to `mail` with `to: REPORT_EMAIL`, subject “Final Bioblitz Results: &lt;eventName&gt;”, HTML body, and attachment: CSV filename `<eventId>-attendees.csv`.

**Env:** `REPORT_EMAIL` (recipient list, e.g. comma-separated).  
**Region:** europe-west2. **Timeout:** 540s. **Memory:** 1GiB.

---

## deleteAccount

**Overview:** Callable function that performs full account deletion and data anonymization for the authenticated user: Firestore data is reassigned to a new anonymous UID, then the Firebase Auth user is deleted.

**Process:**

- Require `request.auth`; use `auth.uid`.
- Load `userData/{uid}` (email, inat_user_id) and `users/{uid}`.
- Generate a new UUID `anonId` for the anonymized identity.
- **userData:** Copy document to `userData/{anonId}` with email and inat_user_id set to null; delete `userData/{uid}`.
- **users:** Copy profile to `users/{anonId}`; delete `users/{uid}`.
- **teams:** For every team where `members` contains `uid`: remove `uid` from `members` and (if present) remove `inat_user_id` from `inatUsers`; if user was `creator`, set `creator` to `anonId`; add `anonId` to `members` and `inatUsers`.
- **observations:** All docs with `userId === uid` are updated to `userId: anonId`.
- **userStats:** All docs with `userId === uid` are updated to `userId: anonId`.
- **events:**  
    - If user had an email: events where `members` contains that email → remove email, add `anon:<anonId>`.  
    - If user had iNat ID: events where `inatIds` contains that ID → remove numeric ID, add `anonId` (string).
- Commit the Firestore batch.
- Call `admin.auth().deleteUser(uid)`.
- Return `{ success: true }`.

**Region:** europe-west2.

---

## onMemberRegistration

**Overview:** Firestore document trigger that fires on creation of `members/{uid}`. Upserts the new member into MailerLite, then assigns them to the "Members" welcome group so MailerLite's welcome automation runs.

**Process:**

- Read the new member doc: `email`, `firstName`, `lastName`, `postcode`, `hub`.
- Resolve `hub` (a `hubs/{hubId}` doc id) to its display name; fall back to the id and log a warning if the hub doc is missing.
- Call `upsertSubscriber` (`POST https://connect.mailerlite.com/api/subscribers`) with:
    - `email`
    - `fields.name = firstName`, `fields.last_name = lastName`
    - `fields.home_hub = <hub display name>`, `fields.z_i_p = postcode`
- On success, call `assignToGroup(subscriberId, "166974912524715765")` (Members group) — this triggers MailerLite's welcome automation.
- All errors are caught and logged via `firebase-functions/logger`; the function never re-throws so the primary Firestore write is unaffected (fire-and-forget).

**Secrets:** `MAILERLITE_API_KEY` (bound via `defineSecret`).
**Region:** europe-west2.

---

## triggerPostEventFollowUp

**Overview:** Scheduled function that runs **daily at 09:00 UTC** (one hour after `sendFinalResults`). For events that ended 4 days ago and have not yet had follow-up sent, it cycles every participant through unassign → 1s wait → reassign on a follow-up group, which forces the linked MailerLite automation to re-fire. A five-group rotation works around MailerLite's 24-hour-per-automation-per-subscriber cooldown so two events ending on the same day cannot collide.

**Process:**

- Load `config/mailerlite` Firestore doc; require `followUpGroupIds: string[]` of length ≥ 5. If the doc is missing or under-filled, log a warning and exit.
- Compute the day window for "4 days ago" in UTC (start-of-day → start-of-next-day).
- Query `events` where `date` falls in that window. Skip events with `followUpEmailSent === true`.
- For each remaining event, pick a rotation index `(eventCounter % 5)` and use `followUpGroupIds[index]` as that event's group.
- For each participant email in `event.members`:
    - `findSubscriber(email)` — skip if not found in MailerLite.
    - `unassignFromGroup(subscriberId, groupId)`
    - `await sleep(1000)` — respect rate limits / cooldown semantics.
    - `assignToGroup(subscriberId, groupId)` — re-firing the automation tied to that group.
    - `await sleep(1000)` between participants.
- After all participants processed, write `{ followUpEmailSent: true, followUpAutomationIndex: index }` to the event doc (server-side via `firebase-admin`; bypasses client rules by design).

The five-automation rotation is a workaround for the current MailerLite plan's per-automation cooldown. It is scheduled for removal in Phase 2 once transactional email moves to SMTP/SendGrid.

**Secrets:** `MAILERLITE_API_KEY` (bound via `defineSecret`).
**Config:** Firestore doc `config/mailerlite` → `followUpGroupIds: string[]` (length 5).
**Region:** europe-west2. **Schedule:** `0 9 * * *` UTC. **Timeout:** 300s. **Memory:** 512MiB.

---

## Secrets & environment

Two patterns are in use:

- **`process.env.X`** for legacy values: `INAT_APP_ID`, `INAT_SECRET`, `INAT_REDIRECT_URI`, `WEBFLOW_ACCESS_TOKEN`, `REPORT_EMAIL`.
- **`defineSecret(...)`** (Google Secret Manager) for new secrets. Currently used for `MAILERLITE_API_KEY`. Bound into a function with `secrets: [mailerliteApiKey]`; reading is via `mailerliteApiKey.value()` at request time.

### Adding `MAILERLITE_API_KEY` to a new environment

```bash
cd functions
firebase use staging                                       # or: prod, default
firebase functions:secrets:set MAILERLITE_API_KEY          # CLI prompts for value
npm run deploy:staging                                     # or: deploy:prod
```

The `secrets:set` command writes a new version to Secret Manager. Functions only see the value once they are re-deployed with the secret bound. Verify after deploy:

```bash
gcloud functions describe onMemberRegistration --region europe-west2 --project rockpool-challenge-staging --gen2 --format="value(serviceConfig.secretEnvironmentVariables)"
```

Should list `MAILERLITE_API_KEY` mapped to the secret.

Rotation: rerun `secrets:set` (creates a new version), then redeploy. Old versions can be destroyed with `firebase functions:secrets:destroy MAILERLITE_API_KEY:<version> --project <alias>`.

### Required IAM (per environment)

The deploying user needs:
- `roles/cloudfunctions.admin` — to set per-function invoker bindings.
- `roles/secretmanager.admin` — to grant the runtime SA access to the secret.

Firebase deploy auto-grants the runtime compute SA `roles/secretmanager.secretAccessor` on bound secrets, but only succeeds if the deploying user has IAM permission to run that bind.

### Local emulator

`defineSecret(...).value()` falls back to `process.env.MAILERLITE_API_KEY` when running outside a deployed function (so emulator/test runs work). Add a gitignored `functions/.env.local` with:

```
MAILERLITE_API_KEY=ml_live_xxxxx
```

`functions/env.example` documents the full env-var template.

### One-time Firestore config

`triggerPostEventFollowUp` reads `config/mailerlite` from Firestore. Create the doc on each environment via Firebase Console → Firestore → `config/mailerlite` with field:

```
followUpGroupIds: ["<id1>", "<id2>", "<id3>", "<id4>", "<id5>"]
```

Five MailerLite group ids, one per follow-up automation in the rotation. Without this doc the function logs a warning and exits cleanly each run.
