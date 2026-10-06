import { expect } from "chai";
import { matchHubByPlaceId, toPlaceId } from "../src/onEventJoin";

/**
 * Hub resolution for the join-confirmation email.
 *
 * THE BUG THESE EXIST FOR, reported by the client on 2026-10-05: every normal
 * event was sending the pilot email. `findHubByPlaceId` queried
 * `where("inatPlaceId", "==", placeId)` with a number, while the hub docs
 * store that field as a STRING, because it is typed by hand in the console.
 * Firestore comparisons are type-strict, so the query matched nothing,
 * returned no error, and every event with a place fell through to the pilot
 * branch.
 *
 * `hubStats` and `hubInatCounts` already coerced via their own `toPlaceId`.
 * This function being the only reader that did not is the whole defect.
 */

describe("toPlaceId", () => {
  it("accepts a number", () => {
    expect(toPlaceId(222420)).to.equal(222420);
  });

  it("accepts the STRING a console edit produces", () => {
    // The actual stored value for the Kilve hub, screenshotted 2026-10-05.
    expect(toPlaceId("222420")).to.equal(222420);
  });

  it("treats empty, null and undefined as no id", () => {
    expect(toPlaceId("")).to.equal(undefined);
    expect(toPlaceId(null)).to.equal(undefined);
    expect(toPlaceId(undefined)).to.equal(undefined);
  });

  it("rejects values that are not a positive whole id", () => {
    expect(toPlaceId("not-a-number")).to.equal(undefined);
    expect(toPlaceId(0)).to.equal(undefined);
    expect(toPlaceId(-5)).to.equal(undefined);
    expect(toPlaceId(12.5)).to.equal(undefined);
  });
});

describe("matchHubByPlaceId", () => {
  // Mirrors production: place ids stored as strings.
  const hubs = [
    { id: "kilve", inatPlaceId: "222420" },
    { id: "east-sands", inatPlaceId: "221941" },
    { id: "pilot-hub", inatPlaceId: "" },
  ];

  it("MATCHES A STRING-STORED PLACE ID against a numeric event place", () => {
    // The regression. Before the fix this returned undefined and the
    // caller sent the pilot email.
    expect(matchHubByPlaceId(hubs, 222420)).to.equal("kilve");
  });

  it("matches a number-stored place id too, so a console fix is not required", () => {
    expect(matchHubByPlaceId([{ id: "kilve", inatPlaceId: 222420 }], 222420))
      .to.equal("kilve");
  });

  it("picks the right hub when several are configured", () => {
    expect(matchHubByPlaceId(hubs, 221941)).to.equal("east-sands");
  });

  it("returns undefined for a place no hub claims, which IS the pilot route", () => {
    // Legitimate: 61 of 221 live child projects have no place id, and some
    // are literally pilot events. They should still get the pilot email.
    expect(matchHubByPlaceId(hubs, 999999)).to.equal(undefined);
  });

  it("never matches a hub whose place id is blank", () => {
    expect(matchHubByPlaceId(hubs, 0)).to.equal(undefined);
  });

  it("ignores hubs with an unusable place id rather than throwing", () => {
    const messy = [{ id: "a", inatPlaceId: null }, { id: "b", inatPlaceId: "abc" }, { id: "c", inatPlaceId: "222420" }];
    expect(matchHubByPlaceId(messy, 222420)).to.equal("c");
  });

  it("is undefined for an empty hubs collection", () => {
    expect(matchHubByPlaceId([], 222420)).to.equal(undefined);
  });
});
