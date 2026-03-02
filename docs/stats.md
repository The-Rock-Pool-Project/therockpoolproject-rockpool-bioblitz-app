# Stats

The Rockpool app is highly statistic centric in order for the competition to work.  Users, teams and taxonomy all collect count and score data. Stats are all updated when the observation sync occurs, keeping the stats up to date with the game observations submitted.

## userStats

**Path**: `userStats/{autoId}`  
**Document ID**: Auto-generated (no semantic ID).

One document per user per event. Used for leaderboards and “best score” queries.

| Field              | Type     | Description |
|--------------------|----------|-------------|
| `userId`           | string   | iNat user name (also Firebase auth ID) |
| `eventId`          | string   | Event slug |
| `observationCount` | number   | Number of observations |
| `potentialScore`   | number   | Sum of observation potential scores |
| `actualScore`      | number   | Sum of research-grade scores |
| `createdAt`        | Timestamp | When created |
| `updatedAt`        | Timestamp? | Last recalc (sync) |

---

## teamStats

**Path**: `teamStats/{autoId}`  
**Document ID**: Auto-generated.

One document per team per event.  Used to rank the teams.

| Field              | Type     | Description |
|--------------------|----------|-------------|
| `teamId`           | string   | Team code (document ID in `teams`) |
| `eventId`          | string   | Event slug |
| `observationCount` | number   | Number of observations |
| `potentialScore`   | number   | Sum of potential scores |
| `actualScore`      | number   | Sum of actual scores |
| `createdAt`        | Timestamp | When created |
| `updatedAt`        | Timestamp? | Last recalc |

---

## taxonomyStats

**Path**: `taxonomyStats/{autoId}`  
**Document ID**: Auto-generated.

Per-event, per-species (taxon) counts and score. Used for taxonomy stats in the Rockpool Verify view, allowing Rockpool to highlight rare finds or most common discovery at a Bioblitz.

| Field        | Type     | Description |
|-------------|----------|-------------|
| `eventId`   | string   | Event slug |
| `taxonId`   | number   | iNaturalist taxon ID |
| `commonName`| string   | Common name |
| `latinName` | string   | Scientific name |
| `imageUrl`  | string \| null | Taxon image URL |
| `count`     | number   | Observation count for this taxon in event |
| `score`     | number   | How much this creature would score |
| `createdAt` | Timestamp | When created |
| `updatedAt` | Timestamp? | Last recalc |

