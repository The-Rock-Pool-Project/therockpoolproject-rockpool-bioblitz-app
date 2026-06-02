#!/usr/bin/env node
// Per-observation score audit. Pulls a user's iNaturalist observations for a
// project, runs them through the scoring engine with full ancestry resolution
// (rarity dataset + live iNat fetch fallback for community taxa outside the
// dataset), and emits a CSV the client can line-up against the R-Shiny view
// to spot any per-obs score differences.
//
// Usage:
//   node scripts/audit-user-score.cjs <projectId> <userLogin>
//   node scripts/audit-user-score.cjs 289814 hamlet_ben
//   node scripts/audit-user-score.cjs 289814 hamlet_ben > /tmp/ben.csv
//
// Requires:
//   - `cd functions && npm run build` so functions/lib/scoring/index.js
//     exists (the script reuses the compiled engine).
//   - Network access to api.inaturalist.org.

"use strict";

const fs = require("node:fs");
const path = require("node:path");

const REPO_ROOT = path.resolve(__dirname, "..");
const SCORING = require(path.join(REPO_ROOT, "functions/lib/scoring/index.js"));
const { loadDatasetFromFile, scoreObservations } = SCORING;

const DATASET_PATH = path.join(REPO_ROOT, "src/assets/data/rarity_scores.json");
const INAT_API = "https://api.inaturalist.org/v1";
const TAXA_BATCH = 30;
const OBS_PAGE = 200;

async function fetchAllObservations(projectId, userLogin) {
  const all = [];
  let page = 1;
  while (true) {
    const url = `${INAT_API}/observations?project_id=${projectId}&user_login=${encodeURIComponent(userLogin)}&per_page=${OBS_PAGE}&page=${page}&order=asc&order_by=id`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`iNat HTTP ${res.status} fetching obs page ${page}`);
    const body = await res.json();
    const results = body.results || [];
    all.push(...results);
    if (results.length < OBS_PAGE) break;
    page++;
  }
  return all;
}

async function fetchTaxonAncestries(ids) {
  const map = new Map();
  for (let i = 0; i < ids.length; i += TAXA_BATCH) {
    const chunk = ids.slice(i, i + TAXA_BATCH);
    const url = `${INAT_API}/taxa/${chunk.join(",")}`;
    const res = await fetch(url);
    if (!res.ok) {
      process.stderr.write(`[warn] /v1/taxa HTTP ${res.status} for chunk starting ${chunk[0]}\n`);
      continue;
    }
    const body = await res.json();
    for (const t of body.results || []) {
      if (typeof t.id !== "number") continue;
      if (Array.isArray(t.ancestor_ids) && t.ancestor_ids.length > 0) {
        map.set(t.id, { ancestry: t.ancestor_ids.join("/"), name: t.name });
      } else if (typeof t.ancestry === "string") {
        map.set(t.id, { ancestry: t.ancestry, name: t.name });
      }
    }
  }
  return map;
}

function csvEscape(v) {
  if (v == null) return "";
  const s = String(v);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

(async () => {
  const projectId = process.argv[2];
  const userLogin = process.argv[3];
  if (!projectId || !userLogin) {
    process.stderr.write("usage: audit-user-score.cjs <projectId> <userLogin>\n");
    process.exit(1);
  }

  const datasetFile = JSON.parse(fs.readFileSync(DATASET_PATH, "utf-8"));
  const dataset = loadDatasetFromFile(datasetFile);
  const datasetRowsByTaxon = new Map();
  for (const row of datasetFile.rows) {
    if (typeof row.taxonId === "number") datasetRowsByTaxon.set(row.taxonId, row);
  }

  process.stderr.write(`[info] fetching obs for ${userLogin} in project ${projectId}\n`);
  const obs = await fetchAllObservations(projectId, userLogin);
  process.stderr.write(`[info] got ${obs.length} obs\n`);

  // Resolve community-taxon ancestry via dataset → live iNat fetch.
  const needFetch = new Set();
  for (const o of obs) {
    const ct = o.community_taxon_id;
    if (typeof ct === "number" && !datasetRowsByTaxon.has(ct)) needFetch.add(ct);
  }
  process.stderr.write(`[info] fetching ancestry for ${needFetch.size} community taxa not in dataset\n`);
  const liveAncestry = await fetchTaxonAncestries([...needFetch]);

  // Build RawObservation array for engine.
  const raws = obs.map((o) => {
    const ct = o.community_taxon_id ?? null;
    const datasetAnc = ct != null ? datasetRowsByTaxon.get(ct)?.ancestry : undefined;
    const liveAnc = ct != null ? liveAncestry.get(ct)?.ancestry : undefined;
    return {
      id: String(o.id),
      userId: o.user?.login ?? "unknown",
      teamId: null,
      taxonId: o.taxon?.id ?? null,
      taxonAncestry: o.taxon?.ancestry ?? "",
      communityTaxonId: ct,
      communityTaxonAncestry: datasetAnc ?? liveAnc ?? null,
      observedAt: o.observed_on ?? o.created_at ?? new Date(0).toISOString(),
    };
  });

  const result = scoreObservations(raws, dataset);
  const breakdown = result.perUser.get(userLogin);
  if (!breakdown) {
    process.stderr.write(`[error] engine produced no breakdown for ${userLogin}\n`);
    process.exit(2);
  }

  // Build per-obs status map: kept_total, kept_verified, pruned (with reason).
  const statusById = new Map();
  for (const k of breakdown.kept) {
    const e = statusById.get(k.obsId) ?? { totalBranch: "", verifiedBranch: "" };
    e.totalBranch = `kept (${k.source}, ${k.points})`;
    statusById.set(k.obsId, e);
  }
  for (const k of breakdown.keptVerified) {
    const e = statusById.get(k.obsId) ?? { totalBranch: "", verifiedBranch: "" };
    e.verifiedBranch = `kept (${k.source}, ${k.points})`;
    statusById.set(k.obsId, e);
  }
  for (const p of breakdown.pruned) {
    const e = statusById.get(p.obsId) ?? { totalBranch: "", verifiedBranch: "" };
    const reason = p.reason.kind === "pruned-by-leaf" ?
      `pruned-by-leaf (covered by obs ${p.reason.coveringObsId} taxon ${p.reason.coveringTaxonId})` :
      p.reason.kind === "duplicate-taxon" ?
        `duplicate-taxon (first obs ${p.reason.firstObsId})` :
        p.reason.kind;
    if (p.branch === "total") e.totalBranch = e.totalBranch || reason;
    else e.verifiedBranch = e.verifiedBranch || reason;
    statusById.set(p.obsId, e);
  }

  // Emit CSV to stdout.
  const headers = [
    "obs_id",
    "iNat_url",
    "observed_on",
    "quality_grade",
    "taxon_id",
    "taxon_name",
    "taxon_points (dataset)",
    "community_taxon_id",
    "community_taxon_name",
    "community_taxon_points (dataset)",
    "community_in_dataset",
    "ancestry_source",
    "total_branch",
    "verified_branch",
  ];
  process.stdout.write(headers.join(",") + "\n");
  for (const o of obs) {
    const status = statusById.get(String(o.id)) ?? { totalBranch: "(not seen)", verifiedBranch: "" };
    const taxonId = o.taxon?.id ?? null;
    const ctId = o.community_taxon_id ?? null;
    const taxonRow = taxonId != null ? datasetRowsByTaxon.get(taxonId) : undefined;
    const ctRow = ctId != null ? datasetRowsByTaxon.get(ctId) : undefined;
    const liveCt = ctId != null ? liveAncestry.get(ctId) : undefined;
    const ancestrySrc = ctId == null ?
      "n/a (no community taxon)" :
      ctRow ?
        "dataset" :
        liveCt ?
          "live iNat" :
          "unresolved";
    const row = [
      o.id,
      `https://www.inaturalist.org/observations/${o.id}`,
      o.observed_on ?? "",
      o.quality_grade ?? "",
      taxonId ?? "",
      o.taxon?.name ?? "",
      taxonRow?.points ?? (taxonId != null ? "(not in dataset)" : ""),
      ctId ?? "",
      ctRow?.name ?? liveCt?.name ?? "",
      ctRow?.points ?? (ctId != null ? "(not in dataset → fallback 200)" : ""),
      ctId == null ? "" : ctRow ? "yes" : "no",
      ancestrySrc,
      status.totalBranch,
      status.verifiedBranch,
    ];
    process.stdout.write(row.map(csvEscape).join(",") + "\n");
  }

  // Summary to stderr so the CSV piped to a file stays clean.
  process.stderr.write("\n=== summary ===\n");
  process.stderr.write(`user        : ${userLogin}\n`);
  process.stderr.write(`raw obs     : ${obs.length}\n`);
  process.stderr.write(`total branch: ${breakdown.total} (kept ${breakdown.kept.length})\n`);
  process.stderr.write(`verified    : ${breakdown.verified} (kept ${breakdown.keptVerified.length})\n`);
  const fallbackCount = breakdown.keptVerified.filter((k) => k.source === "fallback").length;
  process.stderr.write(`verified fallback rows: ${fallbackCount}\n`);
})().catch((err) => {
  process.stderr.write(`[error] ${err.message || err}\n`);
  process.exit(1);
});
