import { expect } from "chai";
import {
  MIN_REFRESH_INTERVAL_MS,
  buildCountQuery,
  planCountRefresh,
  projectYears,
} from "../src/hubInatCounts";

/**
 * Hub figures fetched from iNaturalist, story 7.3.
 *
 * The filter set is the thing worth pinning down. Every figure on the page
 * opens the matching iNat list, so a filter that drifts here — or drifts out
 * of step with the client's URL builder in src/app/models/hub-stats.ts —
 * produces a number that disagrees with the list it opens. That is the exact
 * failure the client asked us to prevent, and it is invisible in code review.
 *
 * The expected query strings below are duplicated verbatim in
 * src/app/models/hub-stats.spec.ts so the two projects, which cannot import
 * each other, cannot silently disagree. The quality grade is part of what
 * must not drift: a figure counted at one grade beside a link filtered at
 * another is the exact failure this pairing exists to prevent.
 */

describe("buildCountQuery", () => {
  it("filters by project, place and research grade, and asks for no rows", () => {
    expect(buildCountQuery({ placeId: 222166 }).toString()).to.equal(
      "project_id=220230&place_id=222166&quality_grade=research&per_page=0",
    );
  });

  it("adds a whole-year window for a year", () => {
    expect(buildCountQuery({ placeId: 222166, year: "2025" }).toString()).to.equal(
      "project_id=220230&place_id=222166&quality_grade=research&d1=2025-01-01&d2=2025-12-31&per_page=0",
    );
  });

  it("filters by user, for the personal row", () => {
    // iNat's user_id accepts a login, which is also our Firebase uid.
    expect(buildCountQuery({ userId: "kimbog" }).toString()).to.equal(
      "project_id=220230&user_id=kimbog&quality_grade=research&per_page=0",
    );
  });

  it("combines place, user and year", () => {
    expect(buildCountQuery({ placeId: 1, userId: "a", year: "2026" }).toString()).to.equal(
      "project_id=220230&place_id=1&user_id=a&quality_grade=research&d1=2026-01-01&d2=2026-12-31&per_page=0",
    );
  });

  it("defaults to research grade when none is asked for", () => {
    // Named rather than left incidental: research grade is the basis every
    // headline figure in the app shares with the list it links to.
    expect(buildCountQuery({ placeId: 1 }).get("quality_grade")).to.equal("research");
  });

  it("asks for needs_id when told to", () => {
    expect(buildCountQuery({ placeId: 222166, grade: "needs_id" }).toString()).to.equal(
      "project_id=220230&place_id=222166&quality_grade=needs_id&per_page=0",
    );
  });

  it("adds a whole-year window to a needs_id query", () => {
    expect(buildCountQuery({ placeId: 222166, year: "2025", grade: "needs_id" }).toString())
      .to.equal(
        "project_id=220230&place_id=222166&quality_grade=needs_id&d1=2025-01-01&d2=2025-12-31&per_page=0",
      );
  });

  it("asks for one participant's needs_id records", () => {
    expect(buildCountQuery({ userId: "kimbog", grade: "needs_id" }).toString()).to.equal(
      "project_id=220230&user_id=kimbog&quality_grade=needs_id&per_page=0",
    );
  });

  it("omits place and user rather than sending empty values", () => {
    // An empty place_id would widen the query to the whole project and the
    // hub would silently show the project's totals.
    const q = buildCountQuery({});
    expect(q.has("place_id")).to.equal(false);
    expect(q.has("user_id")).to.equal(false);
  });
});

describe("projectYears", () => {
  it("runs from the project's first year to the current one", () => {
    expect(projectYears(new Date("2026-09-24T00:00:00Z")))
      .to.deep.equal(["2024", "2025", "2026"]);
  });

  it("grows by itself when the year turns", () => {
    expect(projectYears(new Date("2027-01-01T00:00:00Z")))
      .to.deep.equal(["2024", "2025", "2026", "2027"]);
  });
});

describe("planCountRefresh", () => {
  const NOW = new Date("2026-09-24T12:00:00Z");
  const hub = (over: Record<string, unknown> = {}) =>
    ({ hubId: "castle-beach", inatPlaceId: 1001, fetchedAtMs: null, ...over });

  it("fetches all time plus every project year", () => {
    const jobs = planCountRefresh([hub()], NOW);
    expect(jobs).to.deep.equal([
      { hubId: "castle-beach", placeId: 1001, years: ["2024", "2025", "2026"] },
    ]);
  });

  it("SKIPS a hub with no place id", () => {
    // Story 7.2: a hub without a place has no figures, and a pilot hub
    // deliberately has none. Guessing one would be worse than showing none.
    expect(planCountRefresh([hub({ inatPlaceId: undefined })], NOW)).to.deep.equal([]);
  });

  it("skips a hub fetched within the interval", () => {
    const fresh = NOW.getTime() - (MIN_REFRESH_INTERVAL_MS - 1000);
    expect(planCountRefresh([hub({ fetchedAtMs: fresh })], NOW)).to.deep.equal([]);
  });

  it("refetches once the interval has passed", () => {
    const stale = NOW.getTime() - (MIN_REFRESH_INTERVAL_MS + 1000);
    expect(planCountRefresh([hub({ fetchedAtMs: stale })], NOW)).to.have.length(1);
  });

  it("fetches a hub that has never been fetched", () => {
    expect(planCountRefresh([hub({ fetchedAtMs: null })], NOW)).to.have.length(1);
  });

  it("force ignores the age gate but never the missing place id", () => {
    const fresh = NOW.getTime() - 1000;
    const hubs = [hub({ fetchedAtMs: fresh }), hub({ hubId: "no-place", inatPlaceId: undefined })];
    const jobs = planCountRefresh(hubs, NOW, true);
    expect(jobs.map((j) => j.hubId)).to.deep.equal(["castle-beach"]);
  });
});
