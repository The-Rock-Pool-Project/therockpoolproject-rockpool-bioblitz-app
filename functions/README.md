# Cloud Functions

Backend code for the Rockpool BioBlitz app. Runs on Firebase Cloud Functions
(region `europe-west2`).

## Functions

| Function | Type | What it does |
|---|---|---|
| `getINatToken` | callable | Exchanges an iNaturalist login code for an access token |
| `createCustomToken` | callable | Issues a Firebase sign-in token |
| `getEvents` | callable | Lists current bioblitz events from iNaturalist |
| `onEventJoin` | callable | Sends a hub event-join confirmation email |
| `syncObservations` | scheduled (1 min) | Pulls observations from iNaturalist into the app |
| `sendFinalResults` | scheduled (daily) | Emails end-of-event results |
| `onMemberRegistration` | trigger | Adds new members to the MailerLite welcome list |
| `triggerPostEventFollowUp` | scheduled (daily) | Sends post-event follow-up emails |
| `deleteAccount` | callable | Deletes a user account and their data |

## Develop

```bash
npm install
npm run build      # compile TypeScript
npm run lint       # check code style
npm test           # unit tests
npm run test:load  # rate-limiter load simulation
```

Deploy: `npm run deploy:staging` or `npm run deploy:prod`.

---

## Rate limiting — explained simply

Every minute, `syncObservations` asks iNaturalist for the latest wildlife
sightings so the app's leaderboard stays current.

iNaturalist is a shared, free service. Like a popular help desk, it only
answers so many questions per minute. Ask too fast and it stops replying —
which would mean **sightings silently go missing** from the leaderboard,
especially at a busy 500-person event.

To stay polite and reliable, the app uses two simple ideas.

### 1. The token bucket — never ask too fast

Picture a jar that holds **60 tokens**. Every request to iNaturalist must
spend one token. The jar refills steadily — **one token per second**.

If the jar is empty, the app simply **waits** for the next token before
asking. It can never outrun iNaturalist's limit, no matter how busy the event.

```mermaid
flowchart LR
    A[Need to ask<br/>iNaturalist] --> B{Token in<br/>the jar?}
    B -->|Yes| C[Spend a token<br/>send request]
    B -->|No| D[Wait for the<br/>jar to refill]
    D --> B
```

### 2. Back off and retry — handle a busy day gracefully

Even when polite, iNaturalist occasionally replies *"too busy, try later"*
(or has a momentary glitch). Instead of giving up — which would lose
sightings — the app **waits a moment and tries again**.

Each retry waits a little longer than the last (a few seconds, then more).
It keeps a small budget of retries; almost always the request succeeds well
within it.

```mermaid
flowchart TD
    A[Send request] --> B{Reply?}
    B -->|Success| C[Use the data]
    B -->|Too busy / glitch| D{Retries<br/>left?}
    D -->|Yes| E[Wait a bit longer<br/>then try again]
    E --> A
    D -->|No| F[Stop and log it<br/>rare — flagged for review]
```

### The result

- The app **never floods** iNaturalist with requests.
- A busy moment causes a short, automatic wait — **not lost data**.
- Every request is logged with how much "budget" is left, so the team can
  review how a large event went.

All of this lives in one small file — `src/services/inat-client.ts` — and
every iNaturalist call in the backend goes through it.

---

## Event metadata block

Events come from iNaturalist. iNaturalist only stores an observation **date
range** for a project (`d1`–`d2`), and that range covers the live event *plus*
the days afterwards spent verifying records. The app needs more than that — the
real live start/finish, a verification deadline, a meeting point, and so on.

Organisers supply those by writing a small block inside the iNaturalist
**project description**. The `getEvents` function parses it; the block is then
removed so participants only see normal text.

### The block

Put this anywhere in the iNaturalist project's description:

```
[rockpool]
live-start: 2026-05-18T10:00
live-end: 2026-05-18T11:30
verify-end: 2026-05-25
meeting-point: Car park at Wembury Beach
contact: cornwall@therockpoolproject.co.uk
bring: Wellies, a coat, a fully charged phone
[/rockpool]
```

### How it works

- Everything between `[rockpool]` and `[/rockpool]` is read as `key: value`
  lines — one per line.
- Recognised keys:

  | Key | Meaning |
  |---|---|
  | `live-start` | When the live event begins (drives the app's clock) |
  | `live-end` | When the live event ends (drives the "Time remaining" countdown) |
  | `verify-end` | Deadline for observations to be verified |
  | `meeting-point` | Where to meet — shown on the event page |
  | `contact` | Organiser contact — shown on the event page |
  | `bring` | What participants should bring — shown on the event page |

- **Dates/times** — use `YYYY-MM-DDTHH:MM`. Times with no zone are treated as
  UK time (Europe/London). `verify-end` may be a date only (`2026-05-25`) — it
  resolves to the end of that day.
- **Anything not recognised is ignored** — unknown lines, typos, or extra notes
  do no harm.
- **The block is optional.** With no block (or a missing line), the app falls
  back to iNaturalist's own dates — exactly as before. Existing events keep
  working untouched.

The whole `[rockpool]…[/rockpool]` block is stripped from the description
before it reaches the app, so participants never see it.

Parsing lives in `parseEventMeta` in `src/events.ts`.
