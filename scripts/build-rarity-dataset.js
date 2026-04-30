#!/usr/bin/env node
// Convert client-provided rarity_scores2.1.csv -> shared/scoring-engine/fixtures/rarity_scores.json.
// CSV cols: taxon_id, observations_count, Score, Score100, name, preferred_common_name, comb_names.
// We keep (taxonId, Score100). Fallback for unknown taxa = 200 (confirmed with client, matches R ref).

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SRC = process.env.RARITY_CSV
  || '/Users/alcwynparker/Documents/2026/2026-02-06-RockPool/bmad/docs/client-provided/rarity_scores2.1.csv';

// Secondary CSV provides iNat ancestry (slash-separated IDs) per species taxon_id.
// Used to enrich the demo's typeahead picker so selecting a taxon auto-fills ancestry.
const SRC_ANCESTRY = process.env.SPECIES_CSV
  || '/Users/alcwynparker/Documents/2026/2026-02-06-RockPool/bmad/docs/client-provided/Latest_UK_Species_Scores.csv';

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

const DATASET_VERSION = 'rarity_scores2.1';
const FALLBACK_UNKNOWN = 200;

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

function loadAncestry() {
  const map = new Map();
  if (!fs.existsSync(SRC_ANCESTRY)) {
    console.warn(`[build-rarity-dataset] Ancestry CSV not found: ${SRC_ANCESTRY}. Skipping enrichment.`);
    return map;
  }
  const raw = fs.readFileSync(SRC_ANCESTRY, 'utf8');
  const lines = raw.split(/\r?\n/).filter((l) => l.length > 0);
  const header = parseCsvLine(lines[0]).map((h) => h.trim());
  const iId = header.indexOf('id');
  const iAnc = header.indexOf('ancestry');
  const iName = header.indexOf('name');
  const iCommon = header.indexOf('preferred_common_name');
  if (iId < 0 || iAnc < 0) {
    console.warn('[build-rarity-dataset] Ancestry CSV missing id/ancestry cols.');
    return map;
  }
  for (let i = 1; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i]);
    const id = Number(cells[iId]);
    if (!Number.isFinite(id)) continue;
    map.set(id, {
      ancestry: cells[iAnc] || null,
      name: iName >= 0 ? cells[iName] || null : null,
      commonName: iCommon >= 0 ? cells[iCommon] || null : null,
    });
  }
  return map;
}

function main() {
  if (!fs.existsSync(SRC)) {
    console.error(`[build-rarity-dataset] Source not found: ${SRC}`);
    process.exit(1);
  }

  const ancestryMap = loadAncestry();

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
  if (idxTaxon < 0 || idxScore < 0) {
    console.error(
      `[build-rarity-dataset] Required columns missing. Found: ${header.join(', ')}`
    );
    process.exit(1);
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
    const enrich = ancestryMap.get(taxonId);
    const row = { taxonId, points };
    if (name) row.name = name;
    if (commonName && commonName !== 'NA') row.commonName = commonName;
    if (enrich?.ancestry) {
      row.ancestry = enrich.ancestry;
      withAncestry++;
    }
    rows.push(row);
  }

  const out = {
    datasetVersion: DATASET_VERSION,
    fallbackUnknown: FALLBACK_UNKNOWN,
    rows,
  };

  const payload = JSON.stringify(out) + '\n';
  for (const target of [OUT, OUT_ASSET]) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, payload);
  }
  console.log(
    `[build-rarity-dataset] Wrote ${rows.length} rows (skipped ${skipped}, ${withAncestry} with ancestry) to ${OUT} and ${OUT_ASSET}`
  );
}

main();
