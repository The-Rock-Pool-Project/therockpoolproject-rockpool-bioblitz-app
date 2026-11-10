#!/usr/bin/env node
// Convert client-provided rarity_scores2.1.1.csv -> shared/scoring-engine/fixtures/rarity_scores.json.
// CSV cols: taxon_id, observations_count, Score, Score100, name, preferred_common_name, comb_names, ancestry.
// We keep (taxonId, points, name?, commonName?, ancestry?).
//
// FALLBACK FOR UNKNOWN TAXA depends on the record's quality grade:
//   0   before research grade. Client, 2026-10-08: "records with no IDs
//       listed as 200 points is not ideal ... it's misleading as probably not
//       one of them will actually get 200 points".
//   200 once research grade. Client, 2026-11-10: "Yes it should be 200 points
//       now it's reached research grade". This restores app.R:440-460's
//       out-of-range sentinel for the case it was meant for, a community-agreed
//       species too rare to be in the rarity list.
//
// This closes Outstanding Item 2 in planning/scoring validation strategy.md,
// which carried 200 over from app.R:440-460 provisionally and asked the client
// to choose between "literal 200, or 0/excluded". It is therefore a deliberate
// divergence from the R app, not a parity bug — see that file before
// reconciling our totals against Ben's.

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SRC = process.env.RARITY_CSV
  || path.resolve(__dirname, '..', 'docs', 'rarity_scores2.1.1.csv');

const OUT = path.resolve(
  __dirname,
  '..',
  'shared',
  'scoring-engine',
  'fixtures',
  'rarity_scores.json'
);
// Angular serves from src/assets/ — ship a runtime copy for RarityDatasetService.
const OUT_ASSET = path.resolve(
  __dirname,
  '..',
  'src',
  'assets',
  'data',
  'rarity_scores.json'
);
// The Cloud Functions copy, imported directly by syncObservations.ts. Written
// here because it was previously hand-copied, which let the backend score
// against a dataset the rest of the repo had already moved past.
const OUT_FUNCTIONS = path.resolve(
  __dirname,
  '..',
  'functions',
  'src',
  'assets',
  'rarity_scores.json'
);

const DATASET_VERSION = 'rarity_scores2.1.1';
const FALLBACK_UNKNOWN = 0;
const FALLBACK_UNKNOWN_RESEARCH = 200;

// Minimal CSV row parser supporting quoted fields.
function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuote) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') {
        inQuote = false;
      } else {
        cur += c;
      }
    } else if (c === '"') {
      inQuote = true;
    } else if (c === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += c;
    }
  }
  out.push(cur);
  return out;
}

function main() {
  if (!fs.existsSync(SRC)) {
    console.error(`[build-rarity-dataset] Source not found: ${SRC}`);
    process.exit(1);
  }

  const raw = fs.readFileSync(SRC, 'utf8');
  const lines = raw.split(/\r?\n/).filter((l) => l.length > 0);
  if (lines.length < 2) {
    console.error('[build-rarity-dataset] CSV has no data rows.');
    process.exit(1);
  }

  const header = parseCsvLine(lines[0]).map((h) => h.trim());
  const idxTaxon = header.indexOf('taxon_id');
  const idxScore = header.indexOf('Score100');
  const idxName = header.indexOf('name');
  const idxCommon = header.indexOf('preferred_common_name');
  const idxAncestry = header.indexOf('ancestry');
  if (idxTaxon < 0 || idxScore < 0) {
    console.error(
      `[build-rarity-dataset] Required columns missing. Found: ${header.join(', ')}`
    );
    process.exit(1);
  }
  if (idxAncestry < 0) {
    console.warn('[build-rarity-dataset] No `ancestry` column in source CSV — output rows will lack ancestry. Engine still works but leaf-prune will miss higher-level taxa.');
  }

  const rows = [];
  let skipped = 0;
  let withAncestry = 0;
  for (let i = 1; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i]);
    const taxonId = Number(cells[idxTaxon]);
    const points = Number(cells[idxScore]);
    if (!Number.isFinite(taxonId) || !Number.isFinite(points)) {
      skipped++;
      continue;
    }
    if (points < 1 || points > 100) {
      skipped++;
      continue;
    }
    const name = idxName >= 0 ? cells[idxName] || null : null;
    const commonName = idxCommon >= 0 ? cells[idxCommon] || null : null;
    const ancestry = idxAncestry >= 0 ? cells[idxAncestry] || null : null;
    const row = { taxonId, points };
    if (name) row.name = name;
    if (commonName && commonName !== 'NA') row.commonName = commonName;
    if (ancestry && ancestry !== 'NA') {
      row.ancestry = ancestry;
      withAncestry++;
    }
    rows.push(row);
  }

  const out = {
    datasetVersion: DATASET_VERSION,
    fallbackUnknown: FALLBACK_UNKNOWN,
    fallbackUnknownResearch: FALLBACK_UNKNOWN_RESEARCH,
    rows,
  };

  const payload = JSON.stringify(out) + '\n';
  for (const target of [OUT, OUT_ASSET, OUT_FUNCTIONS]) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, payload);
  }
  console.log(
    `[build-rarity-dataset] Wrote ${rows.length} rows (skipped ${skipped}, ` +
    `${withAncestry} with ancestry) to:\n  ${OUT}\n  ${OUT_ASSET}\n  ${OUT_FUNCTIONS}`
  );
}

main();
