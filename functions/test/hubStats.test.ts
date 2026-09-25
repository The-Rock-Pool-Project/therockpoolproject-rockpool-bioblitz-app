import { expect } from "chai";
import {
  HubDoc,
  HubRebuildInput,
  UmbrellaEvent,
  planHubRebuild,
  resolveHubForEvent,
  toPlaceId,
} from "../src/hubStats";

/**
 * Hub attribution tests, story 7.2.
 *
 * One rule: an event belongs to a hub when its iNat place is the hub's
 * `inatPlaceId`. These pin down that rule and the three things a rebuild must
 * do to make stored data match it — delete stale attributions, zero out hubs
 * that lost everything, and never carry an old year forward. Each failure
 * here would show as plausible-looking wrong numbers rather than an error.
 *
 * Run against `planHubRebuild`, the pure half of the rebuild, so no Firestore
 * emulator is needed.
 */

const CASTLE: HubDoc = { id: "castle-beach", name: "Castle Beach", inatPlaceId: 1001 };
const WHITLEY: HubDoc = { id: "whitley", name: "Whitley Bay", inatPlaceId: 2002 };
const PILOT: HubDoc = { id: "pilot-cove", name: "Pilot Cove" }; // no place, decision 5

const event = (slug: string, placeId?: number, startsAt = "2026-06-01"): UmbrellaEvent =>
  ({ slug, title: slug, placeId, startsAt });

const plan = (overrides: Partial<HubRebuildInput>) => planHubRebuild({
  hubs: [CASTLE, WHITLEY, PILOT],
  events: [],
  existingEventHubIds: [],
  userStats: [],
  taxonomyStats: [],
  ...overrides,
});

describe("resolveHubForEvent", () => {
  it("attributes an event whose place is exactly one hub's", () => {
    expect(resolveHubForEvent({ placeId: 1001 }, [CASTLE, WHITLEY]))
      .to.deep.equal({ hubId: "castle-beach" });
  });

  it("reports noPlace for an event with no place", () => {
    expect(resolveHubForEvent({}, [CASTLE])).to.deep.equal({ hubId: null, reason: "noPlace" });
  });

  it("reports unclaimedPlace for a place no hub carries", () => {
    expect(resolveHubForEvent({ placeId: 9999 }, [CASTLE]))
      .to.deep.equal({ hubId: null, reason: "unclaimedPlace" });
  });

  it("reports conflict, and picks NEITHER, when two hubs carry the place", () => {
    // A coin-flip would be invisible on the page; a gap is counted and shown.
    const twin: HubDoc = { id: "castle-twin", name: "Twin", inatPlaceId: 1001 };
    expect(resolveHubForEvent({ placeId: 1001 }, [CASTLE, twin]))
      .to.deep.equal({ hubId: null, reason: "conflict" });
  });

  it("ignores the event name entirely", () => {
    // The 7.1 name rule and name matching are gone: a national leg at a hub's
    // place counts, and a name that mentions a hub proves nothing.
    expect(resolveHubForEvent({ placeId: 2002 }, [CASTLE, WHITLEY]))
      .to.deep.equal({ hubId: "whitley" });
  });
});

describe("toPlaceId", () => {
  it("accepts a number", () => {
    expect(toPlaceId(1001)).to.equal(1001);
  });

  it("accepts a numeric string, as typed into the console", () => {
    // Without this a hub saved with "1001" silently matches nothing.
    expect(toPlaceId("1001")).to.equal(1001);
  });

  it("rejects anything that is not a positive whole id", () => {
    for (const bad of [undefined, null, "", "abc", 0, -5, 10.5]) {
      expect(toPlaceId(bad), String(bad)).to.equal(undefined);
    }
  });
});

describe("planHubRebuild", () => {
  it("counts every record at an attributed event for that hub", () => {
    const p = plan({
      events: [event("castle-june", 1001)],
      userStats: [
        { eventId: "castle-june", userId: "alice", observationCount: 12, actualScore: 300 },
        { eventId: "castle-june", userId: "bob", observationCount: 3, actualScore: 40 },
      ],
    });
    const castle = p.hubStats.find((h) => h.hub.id === "castle-beach")!.stats;
    expect(castle.totals.events).to.equal(1);
    expect(castle.totals.observations).to.equal(15);
    expect(castle.totals.participants).to.equal(2);
  });

  it("counts RESEARCH-GRADE points only, never the potential score", () => {
    // Story 7.3: this figure sits beside records, species and people that
    // all come from iNat at research grade. Falling back to potentialScore,
    // as it used to, put a points total on the page bigger than the records
    // figure next to it could account for.
    const p = plan({
      events: [event("castle-june", 1001)],
      userStats: [
        { eventId: "castle-june", userId: "alice", observationCount: 5, actualScore: 120, potentialScore: 400 },
        { eventId: "castle-june", userId: "bob", observationCount: 2, actualScore: 0, potentialScore: 90 },
      ],
    });
    const castle = p.hubStats.find((h) => h.hub.id === "castle-beach")!.stats;
    expect(castle.totals.score).to.equal(120);
  });

  it("counts a NATIONAL-named event at a hub's place like any other", () => {
    const p = plan({
      events: [{ slug: "national-bioblitz-whitley-lake", title: "National BioBlitz", placeId: 2002 }],
      userStats: [{ eventId: "national-bioblitz-whitley-lake", userId: "a", observationCount: 162 }],
    });
    expect(p.report.attribution).to.deep.equal([
      { slug: "national-bioblitz-whitley-lake", hubId: "whitley" },
    ]);
    const whitley = p.hubStats.find((h) => h.hub.id === "whitley")!.stats;
    expect(whitley.totals.observations).to.equal(162);
  });

  it("groups unattributed events by what fixes them", () => {
    const twin: HubDoc = { id: "castle-twin", name: "Twin", inatPlaceId: 1001 };
    const p = plan({
      hubs: [CASTLE, twin, WHITLEY],
      events: [event("no-place"), event("unclaimed", 5555), event("contested", 1001)],
    });
    expect(p.report.unattributed).to.deep.equal({
      noPlace: ["no-place"],
      unclaimedPlace: ["unclaimed"],
      conflict: ["contested"],
    });
    expect(p.report.unclaimedPlaces).to.deep.equal([{ placeId: 5555, name: "", events: 1 }]);
    expect(p.report.conflicts).to.deep.equal([
      { placeId: 1001, hubIds: ["castle-beach", "castle-twin"], events: 1 },
    ]);
    expect(p.unattributedEvents).to.equal(3);
  });

  it("leaves a pilot hub's events unattributed", () => {
    // Decision 5: a pilot has no place, so its place is simply unclaimed.
    const p = plan({ events: [event("pilot-cove-july", 7777)] });
    expect(p.report.unattributed.unclaimedPlace).to.deep.equal(["pilot-cove-july"]);
  });

  it("DELETES an attribution that no longer resolves", () => {
    // The event had a hub under the old rules; its place is gone now.
    const p = plan({
      events: [event("lost-its-place")],
      existingEventHubIds: ["lost-its-place"],
    });
    expect(p.deletes).to.deep.equal(["lost-its-place"]);
    expect(p.eventHubs).to.deep.equal([]);
  });

  it("DELETES an attribution for an event no longer in the umbrella", () => {
    const p = plan({
      events: [event("still-here", 1001)],
      existingEventHubIds: ["still-here", "left-the-umbrella"],
    });
    expect(p.deletes).to.deep.equal(["left-the-umbrella"]);
  });

  it("does not delete an attribution that still resolves", () => {
    const p = plan({
      events: [event("castle-june", 1001)],
      existingEventHubIds: ["castle-june"],
    });
    expect(p.deletes).to.deep.equal([]);
    expect(p.eventHubs).to.deep.equal([{ slug: "castle-june", hubId: "castle-beach", year: "2026" }]);
  });

  it("writes ZERO for a hub left with no events, not nothing", () => {
    // Every hub gets a document. Omitting one would leave its old totals.
    const p = plan({ events: [event("castle-june", 1001)] });
    const whitley = p.hubStats.find((h) => h.hub.id === "whitley")!.stats;
    expect(whitley.totals).to.include({ events: 0, observations: 0, species: 0, participants: 0 });
    expect(whitley.byYear).to.deep.equal({});
    expect(p.hubStats.map((h) => h.hub.id))
      .to.have.members(["castle-beach", "whitley", "pilot-cove"]);
  });

  it("only carries years that still have events", () => {
    // The stored doc is replaced whole from this, so an absent year here is
    // an absent year in Firestore — the stale-bucket bug under merge.
    const p = plan({
      events: [event("castle-2026", 1001, "2026-05-01")],
      userStats: [{ eventId: "castle-2026", userId: "a", observationCount: 4 }],
    });
    const castle = p.hubStats.find((h) => h.hub.id === "castle-beach")!.stats;
    expect(Object.keys(castle.byYear)).to.deep.equal(["2026"]);
  });

  it("unions species across a hub's events rather than summing", () => {
    const p = plan({
      events: [event("a", 1001), event("b", 1001)],
      taxonomyStats: [
        { eventId: "a", taxonId: 10, commonName: "Shore crab", count: 5, score: 3 },
        { eventId: "b", taxonId: 10, commonName: "Shore crab", count: 2, score: 3 },
        { eventId: "b", taxonId: 11, commonName: "Snakelocks", count: 1, score: 8 },
      ],
    });
    const castle = p.hubStats.find((h) => h.hub.id === "castle-beach")!.stats;
    expect(castle.totals.species).to.equal(2);
  });

  it("ignores stats for events that are not attributed", () => {
    const p = plan({
      events: [event("no-place")],
      userStats: [{ eventId: "no-place", userId: "a", observationCount: 50 }],
    });
    for (const { stats } of p.hubStats) expect(stats.totals.observations).to.equal(0);
  });
});
