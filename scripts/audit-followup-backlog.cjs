#!/usr/bin/env node
// READ-ONLY audit of the post-event follow-up backlog.
//
// Lists every event that is past its follow-up date and has never been marked
// `followUpEmailSent`, with how many people a follow-up would email. Answers
// "how big is the blast if we drain this?" before anyone decides to.
//
// Writes nothing. Makes no MailerLite calls. Sends no email. The only
// Firestore operations are reads.
//
// WHY IT EXISTS: `triggerPostEventFollowUp` required five MailerLite group ids
// before it would run. The client's workspace has one. From the new app's
// launch until 2026-10-22 the function returned at that gate every day. It
// returned BEFORE touching any event, so nothing was wrongly marked sent and
// the whole backlog is still eligible.
//
// Usage:
//   node scripts/audit-followup-backlog.cjs <projectId> [--days N] [--csv]
//   node scripts/audit-followup-backlog.cjs rockpool-challenge
//   node scripts/audit-followup-backlog.cjs rockpool-challenge --days 365 --csv > /tmp/backlog.csv
//
// Requires:
//   - `gcloud auth application-default login` (or GOOGLE_APPLICATION_CREDENTIALS
//     pointing at a service-account key with Firestore read access).
//   - functions/node_modules installed, for firebase-admin.

"use strict";

const path = require("node:path");

const REPO_ROOT = path.resolve(__dirname, "..");
const admin = require(path.join(REPO_ROOT, "functions/node_modules/firebase-admin"));

// Must match FOLLOW_UP_OFFSET_DAYS in functions/src/triggerPostEventFollowUp.ts.
// Dropped from 4 to 0 on 2026-11-16 when the follow-up moved from five days
// after the event to the morning after. If these drift, the audit reports the
// wrong set of events as still eligible.
const FOLLOW_UP_OFFSET_DAYS = 0;

function parseArgs(argv) {
  const positional = [];
  const opts = { days: 120, csv: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--csv") opts.csv = true;
    else if (a === "--days") opts.days = Number(argv[++i]);
    else positional.push(a);
  }
  opts.projectId = positional[0];
  return opts;
}

// The function queries `where("date", ">=", iso)`, which only ever matches
// STRINGS. Classify what each doc actually holds so the unreachable ones are
// visible rather than silently absent from the audit.
function classifyDate(raw) {
  if (raw === undefined || raw === null) return { kind: "missing", iso: null };
  if (typeof raw === "object" && typeof raw.toDate === "function") {
    // A Firestore Timestamp. Firestore orders timestamps before strings, so a
    // string range query can NEVER match this doc. Permanently invisible to
    // both triggerPostEventFollowUp and sendFinalResults.
    return { kind: "timestamp", iso: raw.toDate().toISOString() };
  }
  if (typeof raw !== "string") return { kind: `other:${typeof raw}`, iso: null };
  if (raw === "") return { kind: "empty", iso: null };
  // A bare "2026-10-17" sorts just below "2026-10-17T00:00:00.000Z", so it is
  // excluded from its own day's window and caught by the previous day's. Off
  // by one, not invisible.
  if (!raw.includes("T")) return { kind: "date-only", iso: `${raw}T00:00:00.000Z` };
  return { kind: "iso", iso: raw };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.projectId) {
    console.error("Usage: node scripts/audit-followup-backlog.cjs <projectId> [--days N] [--csv]");
    process.exit(1);
  }

  admin.initializeApp({ projectId: opts.projectId });
  const db = admin.firestore();

  const now = new Date();
  const cutoff = new Date(now);
  cutoff.setUTCDate(now.getUTCDate() - FOLLOW_UP_OFFSET_DAYS);
  cutoff.setUTCHours(0, 0, 0, 0);

  const horizon = new Date(cutoff);
  horizon.setUTCDate(cutoff.getUTCDate() - opts.days);

  // Read the whole collection rather than a range query: a Timestamp-typed
  // `date` would be excluded by the string range, and those are exactly the
  // docs worth surfacing.
  const snap = await db.collection("events").get();

  const rows = [];
  const unreachable = [];
  const recipients = new Set();

  for (const doc of snap.docs) {
    const data = doc.data();
    if (data.followUpEmailSent === true) continue;

    const { kind, iso } = classifyDate(data.date);
    const members = Array.isArray(data.members) ? data.members : [];

    if (!iso) {
      unreachable.push({ slug: doc.id, kind, members: members.length });
      continue;
    }
    if (iso >= cutoff.toISOString()) continue;      // not yet due
    if (iso < horizon.toISOString()) continue;      // older than --days

    for (const m of members) recipients.add(m);
    rows.push({ slug: doc.id, date: iso, kind, members: members.length });
    if (kind === "timestamp") unreachable.push({ slug: doc.id, kind, members: members.length });
  }

  rows.sort((a, b) => (a.date < b.date ? -1 : 1));

  if (opts.csv) {
    console.log("slug,date,dateKind,memberCount");
    for (const r of rows) console.log(`${r.slug},${r.date},${r.kind},${r.members}`);
    return;
  }

  console.log(`\nFollow-up backlog for ${opts.projectId}`);
  console.log(`Events dated before ${cutoff.toISOString()} and after ${horizon.toISOString()}`);
  console.log(`with followUpEmailSent !== true.\n`);

  if (rows.length === 0) {
    console.log("  (none)\n");
  } else {
    const w = Math.max(...rows.map((r) => r.slug.length), 4);
    console.log(`  ${"slug".padEnd(w)}  ${"date".padEnd(24)}  kind        members`);
    console.log(`  ${"-".repeat(w)}  ${"-".repeat(24)}  ----------  -------`);
    for (const r of rows) {
      console.log(`  ${r.slug.padEnd(w)}  ${r.date.padEnd(24)}  ${r.kind.padEnd(10)}  ${r.members}`);
    }
  }

  const totalMembers = rows.reduce((n, r) => n + r.members, 0);
  console.log(`\n  ${rows.length} event(s) pending.`);
  console.log(`  ${totalMembers} participant slot(s), ${recipients.size} unique email address(es).`);
  console.log(`  A full drain would send roughly ${recipients.size} email(s).`);
  console.log(`  At ~2s per participant, that is ~${Math.ceil(totalMembers * 2 / 60)} minute(s) of run time,`);
  console.log("  spread over consecutive daily runs by the 10-events-per-run cap.\n");

  if (unreachable.length > 0) {
    console.log("  Docs the scheduled query can never reach, whatever the lookback:");
    for (const u of unreachable) {
      console.log(`    ${u.slug}  (date: ${u.kind}, ${u.members} members)`);
    }
    console.log("    A Timestamp or missing `date` is excluded because the query compares strings.\n");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
