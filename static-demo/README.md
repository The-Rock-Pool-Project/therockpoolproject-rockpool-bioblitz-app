# Standalone Scoring Demo

Vanilla HTML + JavaScript demo that exercises the production scoring engine
without Angular, Firebase, or any framework. Useful for client review,
stakeholder demos, or anyone who wants to read the engine source and try it
against arbitrary observations in a browser.

## What's in this directory

- `index.html` — the demo page. All UI logic is inline so you can read it
  top-to-bottom alongside the engine source.
- `engine.mjs` — the scoring engine, bundled from
  `shared/scoring-engine/src/` via esbuild. ESM module imported by `index.html`.
  Source map is inlined for easy debugging.
- `rarity_scores.json` — the live rarity dataset (38,822 taxa from
  `rarity_scores2.1.csv`). Loaded at runtime via `fetch`.

## Running it

Modern browsers won't `fetch()` a local file via `file://` (CORS). Serve the
directory with any static server. Examples:

```sh
# Python 3
cd static-demo
python3 -m http.server 8000
# then open http://localhost:8000/

# Node (if you have npx)
npx --yes serve static-demo

# VS Code: install the "Live Server" extension, right-click index.html
```

## Rebuilding

The engine bundle and dataset copy are committed but stale-able. To regenerate:

```sh
# from repo root
node scripts/build-rarity-dataset.js   # if rarity_scores2.1.csv changed
node scripts/build-static-demo.js      # rebundles engine.mjs + copies dataset
```

## How it relates to the rest of the codebase

- `engine.mjs` is bundled from `shared/scoring-engine/src/`. Same code that
  runs in the Cloud Function (`functions/src/_vendor/scoring-engine/` after
  Phase C) and in the Angular demo (`src/app/pages/scoring-demo/`). No
  divergence by construction — `scripts/build-static-demo.js` rebundles from
  the canonical source.
- `rarity_scores.json` is built by `scripts/build-rarity-dataset.js` from the
  client's `rarity_scores2.1.1.csv` (committed at
  `docs/rarity_scores2.1.1.csv`). The CSV carries ancestry on every row.

## How the scoring works

Read these in order:

1. `shared/scoring-engine/src/engine.ts` — algorithm, with R-source citations.
2. `shared/scoring-engine/src/types.ts` — input and output shapes.
3. `shared/scoring-engine/src/dataset.ts` — how the JSON becomes a lookup map.

The scoring rules themselves are documented in:

- The Rock Pool Project specification: `12-scoring-system.html`.
- The R reference application: `R/league tab module.R`, `app.R`.
