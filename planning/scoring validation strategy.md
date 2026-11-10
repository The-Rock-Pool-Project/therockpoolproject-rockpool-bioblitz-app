# Scoring System Correction + Interactive Demo

## Context

Elixel's existing scoring implementation does not match The Rock Pool Project's scoring specification (`/Users/alcwynparker/Documents/2026/2026-02-06-RockPool/bmad/docs/RockPoolPack-01-04-2026/html/12-scoring-system.html`). Client has flagged this.

The client's own R/Shiny reference app at `/Users/alcwynparker/Documents/2026/2026-02-06-RockPool/bmad/docs/r source/bioblitz_battle_app_buzz-main/` contains the **authoritative scoring implementation** — we port its logic rather than reinvent it. Key files:
- `R/league tab module.R:142-162` — per-player scoring with leaf pruning + Community Taxon verification (era ≥ 2026-01-31)
- `R/league tab module.R:194-263` — team aggregation (note: lines 229-237 contain buggy fallback to `quality_grade`; correct version is line 227)
- `app.R:440-460` — how `Score2.1` is joined onto observations (via `rarity_scores2.1.RData` dataset keyed on `taxon_id`, with `community_taxon_id` override when present; fallback 200 for unknown taxa)

We need to (a) correct the implementation to match spec + reference, and (b) build an interactive demo that runs the exact production scoring code so the client can sign it off before events rely on it.

## Gap Analysis — Spec vs Current Implementation

| # | Spec Requirement | Current State | Status |
|---|---|---|---|
| 1 | **1-100 rarity scale** derived from iNaturalist UK frequency, configurable/pluggable per region | 1-10 inverse-of-count via hardcoded tier table in `src/app/utils/scoring.utils.ts:1-17`; dataset is `src/assets/data/uk_score.json` (raw UK counts only, no pre-computed score) | ❌ Wrong scale, wrong source of truth |
| 2 | **Per-player deduplication** — each taxon counts once per participant | `functions/src/syncObservations.ts:370-385` sums every observation. No GROUP BY taxon. `UserStats.potentialScore` = Σ of all obs | ❌ Missing |
| 3 | **Leaf pruning** across same taxonomic branch per participant | No ancestry traversal anywhere. `parent_id` / `ancestry` defined on `src/app/models/inat.ts:46-47` but never consumed | ❌ Missing |
| 4 | **Higher-level taxa support** (genus/family/order) | Scoring function accepts any count; limited by dataset coverage — `uk_score.json` likely species-level only | ⚠️ Partial (dataset gap) |
| 5 | **Community Taxon verification** (`community_taxon_id` / community taxon field) | Uses `quality_grade === "research"` at `functions/src/syncObservations.ts:247` and `src/app/services/inat-data/inat-data.service.ts:79` | ❌ Wrong field |
| 6 | **Dual score display** (total + verified) for users AND teams | Already tracks `potentialScore` + `actualScore` in `TeamStats` / `UserStats` (`src/app/models/stats.model.ts:3-30`) | ✅ Data shape fine; semantics wrong per #5 |
| 7 | **Team aggregation** with dedup + leaf pruning across combined member obs | `syncObservations.ts:380-385` naïvely sums member obs | ❌ Missing |
| 8 | **Score snapshot** (freeze after verification window, typically 4-5 days) | Not found in current codebase | ❌ Missing |

## Strategy

### Step 1 — Extract a pure, shared `ScoringEngine`

**Why pure + shared**: production scoring logic must run byte-identical in (a) Cloud Function aggregation and (b) interactive demo. Otherwise demo sign-off is worthless. Engine must have zero Firebase / Angular / environment dependencies.

Create `packages/scoring-engine/` (or `shared/scoring/` if monorepo tooling not desired) exposing:

```ts
// Inputs — mirrors shape of the R reference obs_df
type ScoringDataset = {
  lookup: Map<number, number>;       // taxonId -> points (1-100)
  fallbackUnknown: number;           // 0 — records below research grade
  fallbackUnknownResearch: number;   // 200 — research grade (R ref sentinel)
};
type RawObservation = {
  id: string;
  userId: string;
  teamId: string | null;
  taxonId: number;                   // author's (or consensus) taxon from obs.taxon.id
  taxonAncestry: string;             // "/"-separated ancestor IDs from iNat taxon_ancestry
  communityTaxonId: number | null;   // obs.community_taxon_id from iNat
  communityTaxonAncestry: string | null; // ancestry of community taxon — fetched separately
  createdAt: string;
};

// Pure function
scoreObservations(obs: RawObservation[], dataset: ScoringDataset): {
  perUser: Map<userId, ScoreBreakdown>;
  perTeam: Map<teamId, ScoreBreakdown>;
  perTaxon: Map<taxonId, { count: number; points: number }>;
};

type ScoreBreakdown = {
  total: number;                     // Score (all kept observations)
  verified: number;                  // Verif_Score (community-taxon leaf-pruned)
  scoringObs: ScoredObservation[];   // kept obs w/ points + "counted as total/verified"
  prunedObs: PrunedObservation[];    // dropped obs w/ reason + covering leaf taxonId
};
```

**Pipeline** (direct translation of `league tab module.R:147-162`):

1. Group observations by `userId`.
2. Build ancestor set: `allAncestors = union of split(obs.taxonAncestry, "/") for each obs`.
3. **Leaf filter**: keep `obs` where `obs.taxonId NOT IN allAncestors`. This simultaneously handles (a) leaf pruning and (b) the "Crab then Shore crab" case.
4. **Dedup by taxon**: from leaf set, drop subsequent occurrences of same `taxonId`.
5. Lookup points per kept obs. Use `communityTaxonId` points if set, else `taxonId` points (mirrors `app.R:453-459`). Unknown → fallback.
6. Sum → `total`.
7. **Verified branch**: filter to `obs.communityTaxonId != null`. Rebuild ancestor set from `communityTaxonAncestry`. Leaf filter on `communityTaxonId`. Dedup on `communityTaxonId`. Sum → `verified`.
8. **Team aggregation**: combine ALL member obs, re-run steps 2-7 across combined set. (Spec + R ref both confirm: dedup and prune operate on team, not sum of pre-aggregated user scores.)

Wire **existing utility deletion**: delete `src/app/utils/scoring.utils.ts`. All callers (`creature-card.component.ts:35-44`, `observation-card.component.ts:27-31`, `syncObservations.ts:246`) route through the engine.

### Step 2 — Replace dataset

Source of truth: `rarity_scores2.1.RData` from the client's R app (`/Users/alcwynparker/Documents/2026/2026-02-06-RockPool/bmad/docs/r source/bioblitz_battle_app_buzz-main/`). Binary — **ask client to export as CSV/JSON** with columns `{taxon_id, Score100}`. Alternatively: we can load it via an R one-liner (`Rscript -e 'load("rarity_scores2.1.RData"); write.csv(rarity_scores2.1, "out.csv")'`) if we have the file locally.

New dataset shape at `src/assets/data/rarity_scores.json`:
```json
[{"taxonId": 47201, "points": 73}, ...]
```

`uk_score.json` retired (legacy Score1.1 path gone).

**Ancestry handling**: the R app reads `taxon_ancestry` directly from the iNat observation payload (iNat provides `ancestry` as a `/`-separated string on each observation's taxon). No dataset-side ancestry needed — just pass the string through from iNat into `RawObservation.taxonAncestry`.

**Community taxon ancestry**: community taxon is a different taxon ID than author taxon, so its ancestry isn't on the observation. R ref's `com_nodes()` (definition not in extract) fetches this. We replicate by either (a) caching community taxon ancestries in a Firestore `/taxa/{id}` lookup populated lazily on first sync, or (b) calling iNat `/taxa/:id` per distinct `community_taxon_id` during sync. Prefer (a) — fewer API calls, works offline in the demo.

**Unknown-taxon fallback**: R ref sets `Score2.1 = 200` for observations with a `taxon_id` that's not in the rarity dataset. 200 is out-of-range (scale is 1-100); this is a sentinel to flag "unknown rare thing". **ANSWERED TWICE — the current rule is a SPLIT BY QUALITY GRADE, settled 2026-11-10.**

- **Not research grade → 0.** Asked for on 2026-10-08: "records with no IDs listed as 200 points is not ideal ... it's misleading as probably not one of them will actually get 200 points".
- **Research grade → 200.** Confirmed on 2026-11-10: "Yes it should be 200 points now it's reached research grade".

The October answer was implemented as a blanket zero, which read more into it than was said. The objection names records with no IDs; it does not cover a community-agreed species that is simply too rare to be in the rarity list, which is the case the sentinel exists for. That gap surfaced on observation 413575190 (*Pholoe inornata*, rank species, absent from the list, genus *Pholoe* present at 81): research grade on iNat and scoring nothing.

`scripts/build-rarity-dataset.js` emits both values, and the engine chooses between them per OBSERVATION on `RawObservation.researchGrade`, never per branch — a branch-keyed choice would score one record 200 as verified and 0 as potential, so actual would exceed potential on the league table. The sync persists `qualityGrade` on each observation document so a re-score can tell which applies; documents written before 2026-11-10 fall back to `actualScore != null`.

Residual divergence from `app.R:440-460`: our totals are still lower than the R app's for records BELOW research grade whose taxon is missing. That gap is deliberate. Above research grade we now match.

### Step 3 — Fix backend ingestion (`functions/src/syncObservations.ts`)

- **Line 112-154** (`fetchINatObservations`): ensure response includes `community_taxon_id` and taxon `ancestry` string. Both available on iNat's default observation payload; no extra params needed but verify. Store `taxonAncestry` + `communityTaxonId` on `FirebaseObservation`.
- **Line 247**: remove `obs.quality_grade === "research"` scoring override. Per-observation `score` becomes purely informational (raw points from dataset, not verified/deduped). Verification now decided at aggregation time by engine.
- **Lines 370-401** (`recalculateStatsForEvent`): replace naïve summation with `scoreObservations()` call. Pipeline becomes:
  1. Load all obs for event.
  2. For each distinct `communityTaxonId`, fetch ancestry (from cache `/taxa/{id}` or iNat).
  3. Build `RawObservation[]` and pass to engine.
  4. Write `perUser` → `userStats`, `perTeam` → `teamStats`, `perTaxon` → `taxonomyStats`.
- `FirebaseObservation.score` / `actualScore` fields: **retain but reinterpret** — `score` = dataset lookup points (raw), `actualScore` removed (verification is now an engine output, not a per-obs attribute).

### Step 4 — Fix frontend consumers

- `creature-card.component.ts:35-44` — species display. Show dataset `points` directly; no `calculateScore(obsCount)`.
- `observation-card.component.ts:27-31` — per-observation display. Two states: "Counts: N pts" (leaf, first occurrence, verified), "Pruned — covered by [Shore crab]", "Duplicate — already counted". Transparent to users so they understand why.
- Leaderboard (`results.page.ts`, `teams.page.ts`) — already consumes `TeamStats.potentialScore` / `actualScore`. No change beyond semantics.

### Step 5 — Score snapshot (spec item 8)

Admin action on the event: writes a snapshot doc `eventScores/{eventId}/snapshot` with per-user + per-team final verified totals at time of freeze. Leaderboard reads snapshot if present, live otherwise. Simple; bolt-on after engine is done.

### Step 6 — Interactive demo page

Route: `/scoring-demo` (add to `src/app/app-routing.module.ts`). Admin-gated (reuse existing guards).

UI:
- **Dataset picker** — pick or upload a scoring dataset. Shows points distribution histogram.
- **Observation builder** — add observations manually (taxon lookup via iNat typeahead), assign to mock users / teams. Toggle verified (Community Taxon) per observation.
- **Live score panel** — calls the same `scoreObservations()` engine function. Shows:
  - Per-user breakdown: kept obs (with points), pruned obs (with explanation pointing to the leaf that covered it), duplicate obs.
  - Team totals with the same breakdown.
  - Delta between total and verified.
- **Preset scenarios** — the exact scenarios from spec's "Examples" table (`html:100-137`): "Crab then Shore crab", "Shore crab + Velvet swimming crab", "Crab, Shore crab, Snail", "Crab, Seaweed, Snail". Each shows expected vs computed.
- **Spec trace panel** — for every kept / dropped observation, cite the spec rule that applied ("Per-Player Deduplication", "Leaf Pruning", "Community Taxon verification"). Makes sign-off defensible.

Demo reads the same dataset file that the Cloud Function reads in production. Identical engine version. Client signs off on scenarios → we tag that version of the engine + dataset as the release.

### Step 7 — Verification

End-to-end tests (new file `packages/scoring-engine/__tests__/scoring.spec.ts`):
- Unit tests covering each "Examples" row from spec (html:100-137).
- Dedup: same taxon twice → counts once.
- Leaf pruning: {Crab, Shore crab} by same user → only Shore crab.
- Leaf pruning across team: {UserA: Crab, UserB: Shore crab} → only Shore crab at team level.
- Verification: obs with `communityTaxonId = null` excluded from verified, included in total.
- Verification with community taxon != author taxon: Score2.1 uses community taxon points (app.R:454).
- Higher-level taxon with dataset entry scores correctly.
- Unknown taxon: fallback points applied — **0 below research grade, 200 at research grade**, split decided 2026-11-10. Pinned by the `unknown-taxon fallback by quality grade` suite in `engine.spec.ts`, alongside the four older assertions that still cover the 0 case. The `userC`/`team2` totals of 45 (not 245) in the r-parity fixture are unchanged, because the fixture's observations carry no `researchGrade` flag and so take the 0 branch.
- **Parity test against R reference**: feed a fixture observation set through both our engine and an R Shiny snapshot; assert equal totals per user + team.

Manual run:
1. `cd functions && npm run build && firebase emulators:start` — seed fixture event + observations, trigger sync, inspect stats docs.
2. `ionic serve` → `/scoring-demo` → run each preset scenario, confirm matches spec table.
3. Deploy demo to staging URL for client sign-off.

## Critical Files

**Modify:**
- `src/app/utils/scoring.utils.ts` — delete; replace with engine import
- `src/app/services/inat-data/inat-data.service.ts:79` — remove `quality_grade` check; use engine
- `functions/src/syncObservations.ts:112-154` (fetch includes community_taxon_id), `:247` (verification), `:370-401` (aggregation via engine)
- `src/app/models/stats.model.ts` — may add `dataset_version`, `snapshot_at` fields
- `src/app/app-routing.module.ts` — add `/scoring-demo` route
- `src/assets/data/uk_score.json` — replace with new 1-100 dataset + ancestry

**Create:**
- `packages/scoring-engine/src/index.ts` — pure engine
- `packages/scoring-engine/__tests__/scoring.spec.ts` — unit tests covering spec examples
- `src/app/pages/scoring-demo/` — demo page module + component
- `functions/src/scoreSnapshot.ts` — score freeze admin function (Step 5)

**Reuse:**
- `src/app/models/inat.ts:46-47` — `ancestry` / `parent_id` already on taxonomy model
- `src/app/models/stats.model.ts` — `potentialScore` / `actualScore` fields already match "total" / "verified" naming semantically
- Existing admin auth guards for `/scoring-demo` route gating

## Phasing (confirmed full scope A–D)

1. **Phase A** (engine + tests, no UI): Build scoring engine + spec-based test suite + R reference parity test. Fast feedback, zero risk to prod.
2. **Phase B** (demo page): Wire engine to demo UI. Client signs off against spec scenarios.
3. **Phase C** (backend cutover): Replace `syncObservations.ts` aggregation with engine. Add `community_taxon_id` + `taxonAncestry` to `FirebaseObservation`. Deploy behind per-event feature flag (`event.scoringVersion: "v2"`).
4. **Phase D** (frontend cleanup + snapshot): Update `creature-card` / `observation-card` to show pruned/duplicate states. Add score snapshot admin action + `eventScores/{eventId}/snapshot` read path.

Phase A and B ship before any production scoring change — client validates on the demo while prod continues on the old (wrong) system. Cutover only after sign-off.

## Outstanding Items to Confirm with Client

1. **Export of `rarity_scores2.1.RData`** as CSV/JSON (or permission for us to export it ourselves).
2. ~~**Unknown-taxon fallback**: literal 200, or 0/excluded?~~ **CLOSED 2026-11-10 — 0 below research grade, 200 at research grade.** Closed once already on 2026-10-08 as a blanket zero; reopened when that was found to zero the sentinel's intended case too. See the Step 2 note above.
3. **Era switch**: reference app branches on `observed_on < 2026-01-31`. Rock Pool's live events are all post-switch — confirm we don't need a dual-era mode in our engine.
4. **Community taxon ancestry source**: cached `/taxa/{id}` lookup vs live fetch — either works; flagging as implementation decision during Phase A.
