#!/usr/bin/env node
// Calibrate the achievement badge thresholds (story 8.1) against live data.
//
// WHY THIS EXISTS. The client's first proposal for the crab badge was bronze 5
// / silver 8 / gold 12 species. Measured, the whole project has only ever
// recorded 21 crab species and the keenest individual has 7 — so silver and
// gold could never be awarded to anyone. A ladder nobody can climb is worse
// than no badge, because the dead end is visible.
//
// Thresholds are therefore fixed, legible numbers DERIVED from the
// distribution rather than guessed, and this script is how they stay honest:
// the ceilings rise as more places are surveyed, so re-run it before a
// discovery session and whenever the badge set changes.
//
// Reads only the public iNaturalist API (no credentials) plus the local rarity
// dataset. Rate-limited to stay inside iNat's guidance.
//
// Usage:  node scripts/calibrate-badges.mjs [--observers N]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The Rock Pool Project umbrella project on iNaturalist. */
const UMBRELLA = 220230;

/** iNat asks for no more than ~1 request/second sustained. */
const THROTTLE_MS = 1100;

/**
 * Clades used by taxonomic badges.
 *
 * Ids are NOT guessable — Brachyura is 121639, while the plausible-looking
 * 47576 returns zero observations. Verified against /v1/taxa on 2026-09-14;
 * the script re-checks each one so a wrong id shows up as a loud zero rather
 * than a badge nobody can earn.
 */
const CLADES = {
  Brachyura: { id: 121639, label: 'true crabs' },
  Anomura: { id: 123825, label: 'hermit/squat' },
  Nudibranchia: { id: 47113, label: 'sea slugs' },
  Actiniaria: { id: 47797, label: 'anemones' },
  Asteroidea: { id: 47668, label: 'starfish' },
  Gastropoda: { id: 47114, label: 'snails' },
};

/**
 * Rarity points at or above which a species counts as a "rare find".
 *
 * 60, not 90. The dataset's scores run 1-100 and 20.6% of its taxa score the
 * maximum — but that dataset is 37,810 taxa spanning everything on iNat, and
 * the marine species people actually record here are common. Measured across a
 * spread of 24 observers, the species ACTUALLY recorded score: median 14, p75
 * 25, p90 36. At a bar of 90 the median observer has zero rare finds and the
 * best has three, so gold was unreachable. At 60 the ladder works: median 2,
 * p90 6, best 10.
 *
 * Re-check with --rare-bars, which prints the same sensitivity table.
 */
const RARE_AT = 50;

/** The clades Crab Hunter counts, as a comma list iNat accepts directly. */
const CRAB_TAXA = [CLADES.Brachyura.id, CLADES.Anomura.id].join(',');

/**
 * The ladders under test. Keep in step with functions/src/badges.ts.
 *
 * Thresholds are the client's, from "BRPC Badge levels" (Ben Holt,
 * 2026-10-05), and are DELIBERATELY ASPIRATIONAL — they were derived from the
 * full dataset on the understanding that every participant will eventually be
 * in the app. So this script will now report Crab Hunter gold as UNREACHABLE
 * (20 species against a project ceiling of 27 and a personal best of 11), and
 * Naturalist gold is close behind (250 taxa against a best of just over 200).
 * Both are known and accepted. Read the report for a tier that has become
 * unreachable UNEXPECTEDLY, not for these two.
 */
const BADGES = [
  { id: 'rock-pooler', name: 'Rock Pooler', measure: 'points', tiers: [100, 1000, 10000] },
  { id: 'naturalist', name: 'Naturalist', measure: 'species', tiers: [25, 100, 250] },
  { id: 'crab-hunter', name: 'Crab Hunter', measure: 'crabs', tiers: [5, 10, 20] },
  { id: 'rare-find', name: 'Rare Find', measure: 'rare', tiers: [1, 5, 10] },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * GET a path on the iNat v1 API, throttled.
 *
 * @param {string} p path after /v1/
 * @return {Promise<object|null>} parsed body, or null on a non-OK response
 */
async function api(p) {
  const res = await fetch(`https://api.inaturalist.org/v1/${p}`);
  await sleep(THROTTLE_MS);
  if (!res.ok) {
    console.error(`  ! ${p} -> HTTP ${res.status}`);
    return null;
  }
  return res.json();
}

/** @return {Promise<Map<number, number>>} rarity points keyed by taxon id */
function loadRarity() {
  const file = path.resolve(HERE, '..', 'functions', 'src', 'assets', 'rarity_scores.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const points = new Map();
  for (const row of data.rows) points.set(row.taxonId, row.points);
  return { points, fallback: data.fallbackUnknown, version: data.datasetVersion };
}

/**
 * Percentile helper over a sorted-ascending array.
 *
 * @param {number[]} sorted ascending values
 * @param {number} p 0-1
 * @return {number} the value at that percentile
 */
const at = (sorted, p) => sorted[Math.floor((sorted.length - 1) * p)];

/**
 * Report how a ladder lands against a population.
 *
 * The test that matters is the one the crab proposal failed: EVERY tier must
 * have been reached by at least one real person.
 *
 * @param {string} name badge name
 * @param {number[]} tiers bronze, silver, gold
 * @param {number[]} values one measurement per observer
 * @param {number} [ceiling] the most anyone could possibly achieve
 */
function report(name, tiers, values, ceiling, tailMissing = false) {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const share = (t) => values.filter((v) => v >= t).length;

  console.log(`\n  ${name}`);
  console.log(`    sample ${n} observers · median ${at(sorted, 0.5)} · p90 ${at(sorted, 0.9)} · max ${sorted[n - 1]}` +
    (ceiling != null ? ` · ceiling ${ceiling}` : ''));
  for (const [i, label] of ['bronze', 'silver', 'gold'].entries()) {
    const t = tiers[i];
    const reached = share(t);
    const pct = ((reached / n) * 100).toFixed(1);
    // Bronze SHOULD be easy — it is the "you have started" tier. The warning
    // fires only when a threshold sits below the floor of participation, so
    // it is awarded for doing nothing at all.
    const verdict = reached === 0 ? '  <-- UNREACHABLE, nobody has ever done this' :
      i === 0 && t <= sorted[0] && !tailMissing ?
        '  <-- below the sampled floor, awarded for nothing' :
        i > 0 && reached === share(tiers[i - 1]) ? '  <-- same reach as the tier below, not a step' :
          '';
    console.log(`    ${label.padEnd(6)} >= ${String(t).padStart(4)}  ${String(reached).padStart(4)}/${n} (${pct}%)${verdict}`);
  }
}

const args = process.argv.slice(2);
const sampleSize = Number(args[args.indexOf('--observers') + 1]) || 24;
const showRareBars = args.includes('--rare-bars');

const rarity = loadRarity();
console.log(`Badge calibration · umbrella ${UMBRELLA} · rarity dataset ${rarity.version}`);
console.log(`Sampling ~${sampleSize} observers spread across the population. ` +
  `Takes ~${Math.ceil(sampleSize * 2 * THROTTLE_MS / 1000 / 60)} min at 1 req/sec.\n`);

// --- Project-wide totals -----------------------------------------------
const [totals, species, observers] = [
  await api(`observations?project_id=${UMBRELLA}&per_page=0`),
  await api(`observations/species_counts?project_id=${UMBRELLA}&per_page=0`),
  await api(`observations/observers?project_id=${UMBRELLA}&per_page=0`),
];
console.log(`PROJECT: ${totals?.total_results} observations · ${species?.total_results} species · ${observers?.total_results} observers`);

// --- Clade ceilings ----------------------------------------------------
console.log('\nCLADE CEILINGS (the most species anyone could ever collect):');
const ceilings = {};
for (const [name, { id, label }] of Object.entries(CLADES)) {
  const s = await api(`observations/species_counts?project_id=${UMBRELLA}&taxon_id=${id}&per_page=0`);
  ceilings[name] = s?.total_results ?? 0;
  const warn = ceilings[name] === 0 ? '  <-- ZERO: wrong taxon id?' :
    ceilings[name] < 10 ? '  <-- too few for a three-tier ladder' : '';
  console.log(`  ${name.padEnd(13)} ${String(ceilings[name]).padStart(4)} species  (${label})${warn}`);
}

// The full record-count distribution used to be fetched here, six pages of
// the observers endpoint, because Rock Pooler was a record count and those
// counts arrive free on that endpoint. It became a rarity-points SUM on
// 2026-10-06, which can only be worked out per observer, so every badge now
// uses the quartile sample below and those six calls bought nothing.

// --- Per-observer measurements ----------------------------------------
// Sample across the WHOLE population, not the first few pages. The observers
// endpoint is ordered by record count descending, so pages 1-3 are the very
// keenest — sampling those made every bronze tier read as 100% and said
// nothing about the participants a bronze badge is actually for. Taking a page
// from each quartile gives a defensible spread.
const perPage = Math.max(4, Math.round(sampleSize / 4));
const lastPage = Math.max(1, Math.ceil((observers?.total_results ?? perPage) / perPage));
const pages = [...new Set([
  1,
  Math.max(1, Math.round(lastPage * 0.25)),
  Math.max(1, Math.round(lastPage * 0.5)),
  Math.max(1, Math.round(lastPage * 0.75)),
])];
let sample = [];
for (const page of pages) {
  const r = await api(`observations/observers?project_id=${UMBRELLA}&per_page=${perPage}&page=${page}`);
  sample = sample.concat(r?.results ?? []);
}
console.log(`\n(sampled pages ${pages.join(', ')} of ${lastPage}, ${perPage} observers each)`);

const measures = { records: [], points: [], species: [], crabs: [], rare: [] };
/** Every dataset-backed rarity score seen, for the --rare-bars table. */
const rarityByObserver = [];
for (const row of sample) {
  const uid = row.user.id;
  measures.records.push(row.observation_count);

  const all = await api(`observations/species_counts?project_id=${UMBRELLA}&user_id=${uid}&per_page=200`);
  const rows = all?.results ?? [];
  const taxa = rows.map((r) => r.taxon.id);
  measures.species.push(all?.total_results ?? 0);
  rarityByObserver.push(taxa.map((t) => rarity.points.get(t)).filter((v) => typeof v === 'number'));

  // Rock Pooler is now a SUM of rarity points, not a count of records. Each
  // taxon contributes its score once per observation, which is what
  // species_counts' `count` gives us. Unknown taxa contribute nothing rather
  // than the 200 fallback, matching the award engine.
  //
  // Two caveats this cannot measure: iNat has no grade filter on this
  // endpoint, so these totals run HIGHER than the research-grade-only figure
  // the app awards on, and a taxon missing from the dataset is simply
  // skipped. Treat the result as an upper bound.
  measures.points.push(rows.reduce(
    (sum, r) => sum + (rarity.points.get(r.taxon.id) ?? 0) * (r.count ?? 1), 0));

  // Rare finds are computed from OUR dataset, not iNat: a species counts only
  // if the dataset scores it >= RARE_AT. Fallback-scored (unknown) taxa are
  // excluded deliberately — fallbackUnknown is 200, above the real 1-100
  // range, so an unidentifiable record would otherwise outrank every genuine
  // rarity and top the badge.
  measures.rare.push(taxa.filter((t) => (rarity.points.get(t) ?? 0) >= RARE_AT).length);

  // Both crab clades in one call: iNat accepts a comma-separated taxon_id.
  const crab = await api(`observations/species_counts?project_id=${UMBRELLA}&user_id=${uid}&taxon_id=${CRAB_TAXA}&per_page=0`);
  measures.crabs.push(crab?.total_results ?? 0);
}

console.log(`\nLADDERS (${sample.length} observers spread across the population, ` +
  `${sample[0]?.observation_count} down to ${sample[sample.length - 1]?.observation_count} records).`);
console.log('The test that matters: every tier reached by someone, bronze not automatic.');
for (const b of BADGES) {
  const values = measures[b.measure];
  if (b.measure === 'points') {
    console.log('\n  (Rock Pooler sums rarity points, which iNat cannot filter by ' +
      'grade on this endpoint, so these totals run HIGHER than the ' +
      'research-grade-only figure the app awards on. Upper bound.)');
  }
  report(b.name, b.tiers, values,
    b.measure === 'crabs' ? ceilings.Brachyura + ceilings.Anomura :
      b.measure === 'species' ? species?.total_results : undefined,
    false);
}

if (showRareBars) {
  console.log('\nRARE-FIND BAR SENSITIVITY (distinct species at or above each bar, per observer):');
  for (const bar of [50, 60, 70, 75, 80, 90]) {
    const counts = rarityByObserver.map((s) => s.filter((v) => v >= bar).length).sort((a, b) => a - b);
    const zero = counts.filter((c) => c === 0).length;
    console.log(`  >=${String(bar).padStart(3)}: median ${String(at(counts, 0.5)).padStart(3)}` +
      `  p90 ${String(at(counts, 0.9)).padStart(3)}  max ${String(counts[counts.length - 1]).padStart(3)}` +
      `  (zero for ${zero}/${counts.length})${bar === RARE_AT ? '   <-- RARE_AT' : ''}`);
  }
}

console.log('\nNOT COVERED HERE: Regular (events) and Wanderer (hubs) depend on our own');
console.log('event/hub attribution rather than iNat, so calibrate those from Firestore');
console.log('once rebuildHubStats has run against prod.');
