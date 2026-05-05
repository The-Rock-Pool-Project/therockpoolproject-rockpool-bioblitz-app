#!/usr/bin/env node
// Build the standalone static-demo distribution. Bundles the scoring engine
// to ESM via esbuild and copies the rarity dataset alongside index.html.
// Output: static-demo/engine.mjs + static-demo/rarity_scores.json.

'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'static-demo');
const ENGINE_OUT = path.join(OUT_DIR, 'engine.mjs');
const DATASET_SRC = path.join(ROOT, 'src', 'assets', 'data', 'rarity_scores.json');
const DATASET_OUT = path.join(OUT_DIR, 'rarity_scores.json');
const ENGINE_ENTRY = path.join(ROOT, 'shared', 'scoring-engine', 'src', 'index.ts');

if (!fs.existsSync(DATASET_SRC)) {
  console.error(`[build-static-demo] dataset not found: ${DATASET_SRC}`);
  console.error('Run `npm run build:dataset` first.');
  process.exit(1);
}

fs.mkdirSync(OUT_DIR, { recursive: true });

const esbuild = path.join(ROOT, 'node_modules', '.bin', 'esbuild');
execFileSync(
  esbuild,
  [
    ENGINE_ENTRY,
    '--bundle',
    '--format=esm',
    '--target=es2020',
    `--outfile=${ENGINE_OUT}`,
    '--sourcemap=inline',
  ],
  { stdio: 'inherit' }
);

fs.copyFileSync(DATASET_SRC, DATASET_OUT);
console.log(`[build-static-demo] Wrote ${ENGINE_OUT} and ${DATASET_OUT}.`);
