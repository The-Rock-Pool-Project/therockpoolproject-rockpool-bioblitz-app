import { expect } from "chai";
import { tallyFetched } from "../src/eventStats";
import { Observation } from "../src/models/inat";

/**
 * Headline figures for the "Latest BioBlitz" card.
 *
 * `tallyFetched` counts what iNaturalist returned, NOT what we stored. That
 * distinction is the whole reason the card exists in this shape: the sync
 * drops observations by anyone with no team in the event, which at Kilve on
 * 2026-09-26 meant 11 of 65 were kept. The card has to say 65.
 *
 * The species count is deliberately not here. It cannot be derived from this
 * array: iNat counts species, we would be counting distinct taxon ids, and
 * on that same event those were 35 and 47.
 */

const obs = (id: number, login: string | undefined): Observation =>
  ({ id, user: login === undefined ? undefined : { login } } as unknown as Observation);

describe("tallyFetched", () => {
  it("counts every observation, whatever its grade", () => {
    // fetchPages applies no quality_grade filter, so this is the project
    // page's own number. Research grade alone would have shown 19 at Kilve
    // against the 65 the project page displays.
    const result = tallyFetched([obs(1, "a"), obs(2, "b"), obs(3, "a")]);
    expect(result.records).to.equal(3);
  });

  it("counts DISTINCT observers, not observations", () => {
    const result = tallyFetched([obs(1, "a"), obs(2, "a"), obs(3, "a")]);
    expect(result.records).to.equal(3);
    expect(result.people).to.equal(1);
  });

  it("reproduces the real Kilve shape", () => {
    // 65 observations from 5 observers, measured 2026-09-30.
    const logins = ["sharkeee", "xemilywood", "athenaallen24", "jessie_saunders", "fishersam24"];
    const observations = Array.from({ length: 65 }, (_, i) => obs(i, logins[i % logins.length]));
    const result = tallyFetched(observations);
    expect(result.records).to.equal(65);
    expect(result.people).to.equal(5);
  });

  it("is zero for an event with nothing recorded", () => {
    expect(tallyFetched([])).to.deep.equal({ records: 0, people: 0 });
  });

  it("does not count an observation with no user as a person", () => {
    // The record still counts; there is just nobody to attribute it to.
    const result = tallyFetched([obs(1, "a"), obs(2, undefined)]);
    expect(result.records).to.equal(2);
    expect(result.people).to.equal(1);
  });

  it("ignores an empty login rather than counting it as an observer", () => {
    const result = tallyFetched([obs(1, "a"), obs(2, "")]);
    expect(result.people).to.equal(1);
  });
});
