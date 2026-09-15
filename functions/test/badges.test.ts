import { expect } from "chai";
import {
  awardsToWrite,
  foldObservations,
  isInClade,
  tierFor,
  valuesFromState,
} from "../src/badges";

/**
 * Badge engine tests.
 *
 * Concentrated on the four things that can go wrong silently: the tier
 * boundaries, the never-revoked rule, clade matching, and the rarity fallback.
 * Each of these produces a plausible-looking wrong answer rather than an
 * error, which is why they are worth pinning down.
 */

const CRAB_TIERS = [3, 5, 7] as const;

describe("tierFor", () => {
  it("is 0 below bronze", () => {
    expect(tierFor(0, CRAB_TIERS)).to.equal(0);
    expect(tierFor(2, CRAB_TIERS)).to.equal(0);
  });

  it("awards a tier ON the threshold, not past it", () => {
    // Off-by-one here would mean a participant sitting exactly on 3 crab
    // species is told they need 3 crab species.
    expect(tierFor(3, CRAB_TIERS)).to.equal(1);
    expect(tierFor(5, CRAB_TIERS)).to.equal(2);
    expect(tierFor(7, CRAB_TIERS)).to.equal(3);
  });

  it("caps at gold however far past the top threshold", () => {
    expect(tierFor(21, CRAB_TIERS)).to.equal(3);
  });
});

describe("valuesFromState", () => {
  it("sums records across events and counts the events", () => {
    const v = valuesFromState({
      recordsByEvent: { "event-a": 12, "event-b": 3, "event-c": 200 },
    });
    expect(v.records).to.equal(215);
    expect(v.events).to.equal(3);
  });

  it("does not count an event the participant recorded nothing at", () => {
    const v = valuesFromState({ recordsByEvent: { "event-a": 5, "event-b": 0 } });
    expect(v.events).to.equal(1);
  });

  it("reads zero from an empty state rather than throwing", () => {
    const v = valuesFromState({});
    expect(v).to.deep.equal({
      records: 0, events: 0, species: 0, crabs: 0, rare: 0, hubs: 0,
    });
  });
});

describe("awardsToWrite — the never-revoked rule", () => {
  const held = (tier: number) => ({ crabs: { tier } });
  const values = (crabs: number) => ({
    records: 0, species: 0, events: 0, hubs: 0, crabs, rare: 0,
  });

  it("raises a tier that has been reached", () => {
    const out = awardsToWrite(values(5), held(1));
    expect(out["crabs"]).to.have.property("tier", 2);
  });

  it("writes nothing when the tier is unchanged", () => {
    expect(awardsToWrite(values(5), held(2))).to.deep.equal({});
  });

  it("NEVER lowers a tier when the count falls", () => {
    // An iNat re-identification can reduce a distinct-species count. A
    // participant must not lose a badge they have already been shown.
    expect(awardsToWrite(values(2), held(3))).to.deep.equal({});
  });

  it("awards from nothing held at all", () => {
    const out = awardsToWrite(values(3), {});
    expect(out["crabs"]).to.have.property("tier", 1);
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
  const obs = (o: Record<string, unknown>) => ({
    userId: "alice", taxonId: 1, taxonAncestry: "", score: 10, ...o,
  });

  it("counts records and distinct species per user", () => {
    const out = foldObservations([
      obs({ taxonId: 1 }), obs({ taxonId: 1 }), obs({ taxonId: 2 }),
      obs({ userId: "bob", taxonId: 3 }),
    ]);
    expect(out.get("alice")?.records).to.equal(3);
    expect(out.get("alice")?.species.size).to.equal(2);
    expect(out.get("bob")?.records).to.equal(1);
  });

  it("counts a record with no taxon toward records but not species", () => {
    const out = foldObservations([obs({ taxonId: null })]);
    expect(out.get("alice")?.records).to.equal(1);
    expect(out.get("alice")?.species.size).to.equal(0);
  });

  it("counts crabs only for taxa inside Brachyura", () => {
    const out = foldObservations([
      obs({ taxonId: 10, taxonAncestry: "48460/121639/1" }),
      obs({ taxonId: 11, taxonAncestry: "48460/47114/1" }),
    ]);
    expect(out.get("alice")?.crabSpecies.size).to.equal(1);
  });

  it("counts a rare find at or above the bar", () => {
    const out = foldObservations([
      obs({ taxonId: 20, score: 59 }),
      obs({ taxonId: 21, score: 60 }),
      obs({ taxonId: 22, score: 100 }),
    ]);
    expect(out.get("alice")?.rareSpecies.size).to.equal(2);
  });

  it("EXCLUDES fallback-scored records from rare finds", () => {
    // fallbackUnknown is 200, above the real 1-100 range. Without this an
    // unidentifiable record would outrank every genuine rarity and top the
    // badge — the opposite of what it is meant to reward.
    const out = foldObservations([obs({ taxonId: 30, score: 200 })]);
    expect(out.get("alice")?.rareSpecies.size).to.equal(0);
    // ...but it still counts as a record and a species.
    expect(out.get("alice")?.records).to.equal(1);
    expect(out.get("alice")?.species.size).to.equal(1);
  });

  it("skips an observation with no user", () => {
    const out = foldObservations([obs({ userId: undefined })]);
    expect(out.size).to.equal(0);
  });
});
