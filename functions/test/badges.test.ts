import { expect } from "chai";
import rarityDataset from "../src/assets/rarity_scores.json";
import {
  awardsToWrite,
  foldObservations,
  isInClade,
  isResearchGrade,
  pruneToLeaves,
  tierFor,
  valuesFromState,
} from "../src/badges";

/**
 * Badge engine tests.
 *
 * Concentrated on what can go wrong SILENTLY: the tier boundaries, the
 * never-revoked rule, clade matching, the rarity fallback, the research-grade
 * filter and leaf pruning. Every one of these produces a plausible-looking
 * wrong answer rather than an error.
 *
 * Rules per "BRPC Badge levels" (Ben Holt, 2026-10-05) with the client's
 * rulings of 2026-10-06 where the doc and the existing code disagreed.
 */

/** Crab Hunter, post-2026-10-06. */
const CRAB_TIERS = [5, 10, 20] as const;

describe("tierFor", () => {
  it("is 0 below bronze", () => {
    expect(tierFor(0, CRAB_TIERS)).to.equal(0);
    expect(tierFor(4, CRAB_TIERS)).to.equal(0);
  });

  it("awards a tier ON the threshold, not past it", () => {
    // Off-by-one here would mean a participant sitting exactly on 5 crab
    // species is told they need 5 crab species.
    expect(tierFor(5, CRAB_TIERS)).to.equal(1);
    expect(tierFor(10, CRAB_TIERS)).to.equal(2);
    expect(tierFor(20, CRAB_TIERS)).to.equal(3);
  });

  it("caps at gold however far past the top threshold", () => {
    expect(tierFor(40, CRAB_TIERS)).to.equal(3);
  });
});

describe("valuesFromState", () => {
  it("sums POINTS across events, not record counts", () => {
    // Rock Pooler became a rarity-points sum on 2026-10-06. Reading
    // recordsByEvent here would silently report a count where the badge
    // expects points, and the thresholds (100/1,000/10,000) would then be
    // unreachable for everybody.
    const v = valuesFromState({
      recordsByEvent: { "event-a": 12, "event-b": 3 },
      pointsByEvent: { "event-a": 340, "event-b": 85 },
    });
    expect(v.points).to.equal(425);
  });

  it("counts events from recordsByEvent, which is ALL grades", () => {
    // Regular is explicitly not research-grade filtered. An event where
    // somebody recorded plenty but nothing was verified scores zero points
    // and must still count as an event attended.
    const v = valuesFromState({
      recordsByEvent: { "event-a": 12, "event-b": 7 },
      pointsByEvent: { "event-a": 340, "event-b": 0 },
    });
    expect(v.events).to.equal(2);
    expect(v.points).to.equal(340);
  });

  it("does not count an event the participant recorded nothing at", () => {
    const v = valuesFromState({ recordsByEvent: { "event-a": 5, "event-b": 0 } });
    expect(v.events).to.equal(1);
  });

  it("leaf-prunes the species count", () => {
    const v = valuesFromState({
      speciesTaxa: { "52523": "48460/121639", "121639": "48460" },
    });
    expect(v.species).to.equal(1);
  });

  it("falls back to the legacy bare-id list until a rebuild runs", () => {
    // Pre-2026-10-06 state has `species` and no `speciesTaxa`. Reporting
    // zero would make every established participant look brand new.
    const v = valuesFromState({ species: [1, 2, 3] });
    expect(v.species).to.equal(3);
  });

  it("does not COLLAPSE the count mid-migration when both are present", () => {
    // The window between deploying and running a rebuild: the legacy list is
    // complete, speciesTaxa holds only the events synced since. Preferring
    // the new field here would drop an established participant from 5 to 1
    // while their earned tier stayed on screen.
    const v = valuesFromState({
      species: [1, 2, 3, 4, 5],
      speciesTaxa: { "52523": "48460/121639", "121639": "48460" },
    });
    expect(v.species).to.equal(5);
  });

  it("uses the pruned figure alone once a rebuild has dropped the legacy list", () => {
    const v = valuesFromState({
      speciesTaxa: { "52523": "48460/121639", "121639": "48460" },
    });
    expect(v.species).to.equal(1);
  });

  it("reads zero from an empty state rather than throwing", () => {
    const v = valuesFromState({});
    expect(v).to.deep.equal({
      points: 0, events: 0, species: 0, crabs: 0, rare: 0, hubs: 0,
    });
  });
});

describe("pruneToLeaves", () => {
  it("drops an ancestor when a descendant was also recorded", () => {
    // Ben's own example: Carcinus (genus) and Carcinus maenas (species) are
    // one taxon, not two.
    expect(pruneToLeaves({
      "52523": "48460/47120/121639/52522",
      "52522": "48460/47120/121639",
    })).to.equal(1);
  });

  it("keeps siblings, which share an ancestor but not a line", () => {
    expect(pruneToLeaves({
      "52523": "48460/121639",
      "120553": "48460/121639",
    })).to.equal(2);
  });

  it("keeps an unrelated pair", () => {
    expect(pruneToLeaves({
      "52523": "48460/121639",
      "47113": "48460/47114",
    })).to.equal(2);
  });

  it("prunes a three-deep chain to its leaf", () => {
    expect(pruneToLeaves({
      "3": "48460/1/2",
      "2": "48460/1",
      "1": "48460",
    })).to.equal(1);
  });

  it("does NOT let a taxon prune itself", () => {
    // iNat's `ancestry` excludes the taxon itself. If that ever changed,
    // every taxon would prune itself and Naturalist would read zero for
    // everybody — a failure that looks like an empty database, not a bug.
    expect(pruneToLeaves({
      "52523": "48460/121639/52523",
      "120553": "48460/121639/120553",
    })).to.equal(2);
  });

  it("handles one taxon, none, and a missing ancestry", () => {
    expect(pruneToLeaves({})).to.equal(0);
    expect(pruneToLeaves({ "52523": "48460/121639" })).to.equal(1);
    expect(pruneToLeaves({ "52523": "", "120553": "" })).to.equal(2);
  });
});

describe("awardsToWrite — the never-revoked rule", () => {
  const held = (tier: number) => ({ crabs: { tier } });
  const values = (crabs: number) => ({
    points: 0, species: 0, events: 0, hubs: 0, crabs, rare: 0,
  });

  it("raises a tier that has been reached", () => {
    const out = awardsToWrite(values(10), held(1));
    expect(out["crabs"]).to.have.property("tier", 2);
  });

  it("writes nothing when the tier is unchanged", () => {
    expect(awardsToWrite(values(10), held(2))).to.deep.equal({});
  });

  it("NEVER lowers a tier when the count falls", () => {
    // Research grade can be LOST when an identification is disputed, so
    // these counts genuinely move both ways. Client decision 2026-10-06:
    // show the falling number, but never take the badge back.
    expect(awardsToWrite(values(4), held(3))).to.deep.equal({});
  });

  it("awards from nothing held at all", () => {
    const out = awardsToWrite(values(5), {});
    expect(out["crabs"]).to.have.property("tier", 1);
  });

  it("writes the Rock Pooler award under `points`, not `records`", () => {
    // The badge id is a PERSISTED key: it names the field in
    // userBadges/{uid}. Renaming it back would orphan awards rather than
    // correct them, because awards are never revoked.
    const out = awardsToWrite(
      { points: 1000, species: 0, events: 0, hubs: 0, crabs: 0, rare: 0 },
      {},
    );
    expect(out["points"]).to.have.property("tier", 2);
    expect(out).to.not.have.property("records");
  });
});

describe("isResearchGrade", () => {
  it("reads the presence of actualScore as the grade", () => {
    // syncObservations sets actualScore to the score when iNat reports
    // quality_grade === "research", and null otherwise.
    expect(isResearchGrade({ actualScore: 14 })).to.equal(true);
    expect(isResearchGrade({ actualScore: 0 })).to.equal(true);
    expect(isResearchGrade({ actualScore: null })).to.equal(false);
  });

  it("treats an observation stored before the field existed as ungraded", () => {
    // It backfills on the next sync of its event. Counting it as graded
    // would credit points we never measured.
    expect(isResearchGrade({})).to.equal(false);
  });
});

describe("isInClade", () => {
  const BRACHYURA = 121639;

  it("matches a taxon inside the clade", () => {
    expect(isInClade("48460/1/47120/121639/47734", BRACHYURA)).to.equal(true);
  });

  it("matches the clade at either end of the chain", () => {
    expect(isInClade("121639/47734", BRACHYURA)).to.equal(true);
    expect(isInClade("48460/1/121639", BRACHYURA)).to.equal(true);
  });

  it("does not match a longer id that merely contains the clade id", () => {
    // The substring trap: 1216390 is not Brachyura.
    expect(isInClade("48460/1216390/47734", BRACHYURA)).to.equal(false);
    expect(isInClade("48460/9121639/47734", BRACHYURA)).to.equal(false);
  });

  it("handles a missing ancestry", () => {
    expect(isInClade(null, BRACHYURA)).to.equal(false);
    expect(isInClade("", BRACHYURA)).to.equal(false);
  });
});

describe("foldObservations", () => {
  /** Research grade by default: actualScore mirrors score. */
  const obs = (o: Record<string, unknown>) => {
    const base = {
      userId: "alice", taxonId: 1, taxonAncestry: "", taxonRank: "species",
      score: 10,
    };
    const merged = { ...base, ...o };
    return "actualScore" in o ? merged : { ...merged, actualScore: merged.score };
  };

  it("counts records and distinct species per user", () => {
    const out = foldObservations([
      obs({ taxonId: 1 }), obs({ taxonId: 1 }), obs({ taxonId: 2 }),
      obs({ userId: "bob", taxonId: 3 }),
    ]);
    expect(out.get("alice")?.records).to.equal(3);
    expect(out.get("alice")?.speciesTaxa.size).to.equal(2);
    expect(out.get("bob")?.records).to.equal(1);
  });

  it("sums rarity points from the RESEARCH-GRADE score", () => {
    const out = foldObservations([
      obs({ taxonId: 1, score: 14 }),
      obs({ taxonId: 2, score: 36 }),
    ]);
    expect(out.get("alice")?.points).to.equal(50);
  });

  it("counts an unverified record toward records but NOTHING else", () => {
    // Regular is all-grades; the other four badges are not. Getting this
    // backwards would quietly stop attendance counting for anyone whose
    // records have not been verified yet.
    const out = foldObservations([
      obs({ taxonId: 5, score: 80, actualScore: null }),
    ]);
    const a = out.get("alice");
    expect(a?.records).to.equal(1);
    expect(a?.points).to.equal(0);
    expect(a?.speciesTaxa.size).to.equal(0);
    expect(a?.rareSpecies.size).to.equal(0);
  });

  it("counts a record with no taxon toward records and points, not species", () => {
    const out = foldObservations([obs({ taxonId: null, score: 12 })]);
    expect(out.get("alice")?.records).to.equal(1);
    expect(out.get("alice")?.points).to.equal(12);
    expect(out.get("alice")?.speciesTaxa.size).to.equal(0);
  });

  it("keeps each species' ancestry, which leaf pruning needs", () => {
    const out = foldObservations([
      obs({ taxonId: 52523, taxonAncestry: "48460/121639" }),
    ]);
    expect(out.get("alice")?.speciesTaxa.get(52523)).to.equal("48460/121639");
  });

  it("counts crabs in Brachyura AND Anomura", () => {
    // Anomura was missing until 2026-10-06. Nine of the 27 species in Ben's
    // list are Anomura, so leaving it out lost a third of the badge.
    const out = foldObservations([
      obs({ taxonId: 52523, taxonAncestry: "48460/121639/1" }),  // Brachyura
      obs({ taxonId: 152975, taxonAncestry: "48460/123825/1" }), // Anomura
      obs({ taxonId: 11, taxonAncestry: "48460/47114/1" }),      // neither
    ]);
    expect(out.get("alice")?.crabSpecies.size).to.equal(2);
  });

  it("counts crabs identified to SPECIES only, not to genus", () => {
    // "a Carcinus" is not a crab species found, per Ben's doc.
    const out = foldObservations([
      obs({ taxonId: 52522, taxonAncestry: "48460/121639", taxonRank: "genus" }),
      obs({ taxonId: 52523, taxonAncestry: "48460/121639", taxonRank: "species" }),
    ]);
    expect(out.get("alice")?.crabSpecies.size).to.equal(1);
    // The genus record still counts toward Naturalist, where pruning
    // handles the overlap instead.
    expect(out.get("alice")?.speciesTaxa.size).to.equal(2);
  });

  it("counts a rare find at or above the bar, now 50", () => {
    const out = foldObservations([
      obs({ taxonId: 20, score: 49 }),
      obs({ taxonId: 21, score: 50 }),
      obs({ taxonId: 22, score: 100 }),
    ]);
    expect(out.get("alice")?.rareSpecies.size).to.equal(2);
  });

  it("EXCLUDES fallback-scored records from rare finds", () => {
    // An unknown taxon scores 0 as of 2026-10-08, when the client replaced
    // the R reference's 200 ("probably not one of them will actually get 200
    // points"). It is excluded by failing the rare bar, where it used to need
    // an explicit sentinel guard, because 200 sat ABOVE the 1-100 range and
    // would otherwise have topped the badge.
    const out = foldObservations([obs({ taxonId: 30, score: 0 })]);
    expect(out.get("alice")?.rareSpecies.size).to.equal(0);
    // ...but it still counts as a record and a species.
    expect(out.get("alice")?.records).to.equal(1);
    expect(out.get("alice")?.speciesTaxa.size).to.equal(1);
  });

  it("keeps the dataset fallback below the rare bar, which is what excludes it", () => {
    // THE REAL INVARIANT, now that the explicit sentinel guard is gone.
    // Rare Find only ignores unidentified records because an unknown taxon
    // scores below RARE_AT. Raise the fallback back above 50 and a record
    // nobody has identified silently tops the badge again — with nothing in
    // badges.ts to stop it. This is the thing that fails if that happens.
    expect(
      (rarityDataset as { fallbackUnknown: number }).fallbackUnknown,
      "unknown taxa must score below the rare bar, or badges.ts needs its guard back",
    ).to.be.lessThan(50);
  });

  it("skips an observation with no user", () => {
    const out = foldObservations([obs({ userId: undefined })]);
    expect(out.size).to.equal(0);
  });
});
