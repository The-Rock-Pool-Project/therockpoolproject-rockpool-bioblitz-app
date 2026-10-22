import { expect } from "chai";
import {
  FollowUpOutcome,
  followUpWindow,
  selectRotationGroup,
  shouldMarkSent,
} from "../src/triggerPostEventFollowUp";

/**
 * THE BUG THESE EXIST FOR, reported by the client on 2026-10-22: post-event
 * follow-up emails had not gone out since the new app launched.
 *
 * `triggerPostEventFollowUp` required five MailerLite group ids before it
 * would do anything. The client's workspace has exactly one follow-up group
 * (176396691452200328); the five rotation ids named in planning/story 2.2.md
 * were never created. So the function woke at 09:00 UTC every day, logged
 * "followUpGroupIds has 1 entries; need at least 5. Skipping run." at WARN,
 * and returned. Nothing errored and nothing alerted.
 *
 * The rotation only dodges MailerLite's 24h per-automation cooldown when one
 * subscriber attends two events ending the same day. It is an optimisation,
 * so one group is enough to run, and these tests pin that down.
 */

describe("followUpWindow", () => {
  // 09:00 UTC on 2026-10-22, the run that logged the gate warning in prod.
  const now = new Date("2026-10-22T09:00:00.000Z");

  it("with the default lookback reproduces the original single-day window", () => {
    // The pre-fix code did `now - 5 days` at UTC midnight, then +1 day.
    const { startIso, endIso } = followUpWindow(now, 1);
    expect(startIso).to.equal("2026-10-17T00:00:00.000Z");
    expect(endIso).to.equal("2026-10-18T00:00:00.000Z");
  });

  it("defaults to a one-day window when no lookback is given", () => {
    expect(followUpWindow(now)).to.deep.equal(followUpWindow(now, 1));
  });

  it("widens backwards, holding the end fixed, so a missed day is reachable", () => {
    const { startIso, endIso } = followUpWindow(now, 30);
    expect(startIso).to.equal("2026-09-18T00:00:00.000Z");
    // The end never moves: an event is never followed up early.
    expect(endIso).to.equal("2026-10-18T00:00:00.000Z");
  });

  it("falls back to one day for nonsense lookbacks", () => {
    const expected = followUpWindow(now, 1);
    expect(followUpWindow(now, 0)).to.deep.equal(expected);
    expect(followUpWindow(now, -5)).to.deep.equal(expected);
    expect(followUpWindow(now, NaN)).to.deep.equal(expected);
  });

  it("snaps to UTC midnight whatever time of day it runs", () => {
    const early = followUpWindow(new Date("2026-10-22T00:00:01.000Z"), 1);
    const late = followUpWindow(new Date("2026-10-22T23:59:59.000Z"), 1);
    expect(early).to.deep.equal(late);
  });

  it("brackets a normal iNat-derived event date", () => {
    // `deriveDates` always produces new Date(d1).toISOString().
    const eventDate = new Date("2026-10-17T10:30:00Z").toISOString();
    const { startIso, endIso } = followUpWindow(now, 1);
    expect(eventDate >= startIso && eventDate < endIso).to.equal(true);
  });

  it("puts a BST event on the previous UTC day", () => {
    // 00:30 British Summer Time on the 18th is 23:30 UTC on the 17th, so it
    // is picked up by the run that covers the 17th, not the 18th.
    const eventDate = new Date("2026-10-18T00:30:00+01:00").toISOString();
    expect(eventDate).to.equal("2026-10-17T23:30:00.000Z");
    const { startIso, endIso } = followUpWindow(now, 1);
    expect(eventDate >= startIso && eventDate < endIso).to.equal(true);
  });

  it("treats a date-only `date` as the end of the PREVIOUS day", () => {
    // Lexicographic: "" sorts before "T", so a bare "2026-10-17" sits just
    // below "2026-10-17T00:00:00.000Z". Legacy Webflow-era docs carry exactly
    // this shape. They are not invisible, but they are off by one day.
    const legacy = "2026-10-17";

    // Excluded from the window for its own date ...
    const ownDay = followUpWindow(now, 1);
    expect(ownDay.startIso).to.equal("2026-10-17T00:00:00.000Z");
    expect(legacy >= ownDay.startIso).to.equal(false);

    // ... and caught by the preceding day's window instead, one run early.
    const dayBefore = followUpWindow(new Date("2026-10-21T09:00:00.000Z"), 1);
    expect(dayBefore.startIso).to.equal("2026-10-16T00:00:00.000Z");
    expect(legacy >= dayBefore.startIso && legacy < dayBefore.endIso).to.equal(true);
  });

  it("can never match an empty `date`", () => {
    // deriveDates returns { startsAt: "" } for a project with no d1.
    const { startIso } = followUpWindow(now, 1);
    expect("" >= startIso).to.equal(false);
  });
});

describe("selectRotationGroup", () => {
  const five = ["g0", "g1", "g2", "g3", "g4"];

  it("runs on the single group the client actually has", () => {
    // The whole bug: one id is enough to send, it just cannot rotate.
    const only = ["176396691452200328"];
    expect(selectRotationGroup(only, 0)).to.deep.equal({ groupId: "176396691452200328", index: 0 });
    expect(selectRotationGroup(only, 7)).to.deep.equal({ groupId: "176396691452200328", index: 0 });
  });

  it("cycles through a full rotation", () => {
    expect(selectRotationGroup(five, 0)?.index).to.equal(0);
    expect(selectRotationGroup(five, 4)?.index).to.equal(4);
    expect(selectRotationGroup(five, 5)?.index).to.equal(0);
    expect(selectRotationGroup(five, 6)?.groupId).to.equal("g1");
  });

  it("returns null only when nothing is configured", () => {
    expect(selectRotationGroup([], 0)).to.equal(null);
  });
});

describe("shouldMarkSent", () => {
  const outcome = (over: Partial<FollowUpOutcome>): FollowUpOutcome => ({
    attempted: 0, succeeded: 0, missingSubscriber: 0, failed: 0, ...over,
  });

  it("marks an event with no participants", () => {
    expect(shouldMarkSent(outcome({}))).to.equal(true);
  });

  it("marks on a partial success, so nobody is emailed twice", () => {
    expect(shouldMarkSent(outcome({ attempted: 10, succeeded: 9, failed: 1 }))).to.equal(true);
  });

  it("marks when one participant got through", () => {
    expect(shouldMarkSent(outcome({ attempted: 5, succeeded: 1, missingSubscriber: 4 }))).to.equal(true);
  });

  it("does NOT mark when nothing was sent", () => {
    // A missing API key makes every mailerlite call return null/false without
    // throwing. The old code marked the event sent anyway and the single-day
    // window then moved on, destroying the event's only chance of follow-up.
    expect(shouldMarkSent(outcome({ attempted: 10, failed: 10 }))).to.equal(false);
    expect(shouldMarkSent(outcome({ attempted: 10, missingSubscriber: 10 }))).to.equal(false);
  });
});
