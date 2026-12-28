import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, db } from "../core/db";
import { logEvent } from "../core/events";
import { resetDatabase, staff } from "../core/testing";
import { computeMetrics, getDashboard, hoursWaitingOnCompliance, type MetricEvent } from "./index";

/** Monday, December 28, 2026, noon in Toronto. */
const NOW = new Date("2026-12-28T17:00:00Z");
const at = (time: string) => new Date(`${time}:00Z`);
const event = (assetId: number, type: string, time: string, findingId: number | null = null, ruleId: string | null = null): MetricEvent => ({ assetId, type, createdAt: at(time), findingId, ruleId });

/**
 * Worked by hand:
 * Ad 1: submitted Dec 14 12:00, sent back Dec 15 12:00 (24 h), revised Dec 17 12:00, approved Dec 17 22:00 (10 h).
 *       82 h in total, 34 h waiting on compliance, 2 rounds. Reopened on Dec 26 17:00, 2 days ago.
 * Ad 2: submitted Dec 21 12:00, approved Dec 21 18:00. 6 h, 6 h, 1 round.
 * Ad 3: submitted Dec 23 17:00, still in review after 5 days.
 * Ad 4: submitted Dec 20 12:00, sent back Dec 21 17:00, 7 days ago.
 * Ad 5: approved in October. Outside 30 days, inside 90.
 * Ad 6: withdrawn, so not in the backlog.
 */
const EVENTS = [
  event(5, "submitted", "2026-10-13T12:00"), event(5, "approved", "2026-10-15T12:00"),
  event(1, "submitted", "2026-12-14T12:00"), event(1, "check_completed", "2026-12-14T12:01"),
  event(1, "finding_accepted", "2026-12-15T11:00", 1, "fee-claim"), event(1, "finding_accepted", "2026-12-15T11:01", 2, "urgency"),
  event(1, "changes_requested", "2026-12-15T12:00"), event(1, "revised", "2026-12-17T12:00"),
  event(1, "finding_dismissed", "2026-12-17T21:00", 3, "urgency"), event(1, "approved", "2026-12-17T22:00"),
  event(4, "submitted", "2026-12-20T12:00"),
  event(2, "submitted", "2026-12-21T12:00"),
  event(4, "changes_requested", "2026-12-21T17:00"),
  event(2, "finding_accepted", "2026-12-21T17:30", 4, "urgency"), event(2, "finding_dismissed", "2026-12-21T17:40", 4, "urgency"),
  event(2, "finding_dismissed", "2026-12-21T17:45", 5, "superlative"), event(2, "finding_reopened", "2026-12-21T17:50", 5, "superlative"),
  event(2, "approved", "2026-12-21T18:00"),
  event(6, "submitted", "2026-12-22T12:00"), event(6, "withdrawn", "2026-12-22T13:00"),
  event(3, "submitted", "2026-12-23T17:00"),
  event(1, "rereview_opened", "2026-12-26T17:00"),
];

describe("computeMetrics", () => {
  const metrics = computeMetrics(EVENTS, 30, NOW);
  it("matches the approval figures worked by hand", () => {
    expect(metrics).toMatchObject({ decided: 2, medianHoursToApproval: 44, medianHoursWaiting: 20, medianRounds: 1.5, firstPassRate: 0.5 });
  });
  it("shows the backlog as it is now", () => {
    expect(metrics.backlog).toEqual([
      { status: "in_review", count: 1, oldestDays: 5 }, { status: "needs_rereview", count: 1, oldestDays: 2 }, { status: "changes_requested", count: 1, oldestDays: 7 },
    ]);
  });
  it("counts by Toronto week from Monday, with empty weeks", () => {
    expect(metrics.weekly).toEqual([
      { weekStart: "2026-11-23", submitted: 0, approved: 0 }, { weekStart: "2026-11-30", submitted: 0, approved: 0 }, { weekStart: "2026-12-07", submitted: 0, approved: 0 },
      { weekStart: "2026-12-14", submitted: 2, approved: 1 }, { weekStart: "2026-12-21", submitted: 3, approved: 1 }, { weekStart: "2026-12-28", submitted: 0, approved: 0 },
    ]);
    // 11 PM on Sunday in Toronto is already Monday in UTC.
    expect(computeMetrics([event(9, "submitted", "2026-12-28T04:00")], 30, NOW).weekly.at(-2)).toMatchObject({ submitted: 1 });
  });
  it("counts each finding once, by its latest decision", () => {
    expect(metrics.topRules).toEqual([{ ruleId: "urgency", count: 3, dismissedRate: 2 / 3 }, { ruleId: "fee-claim", count: 1, dismissedRate: 0 }]);
  });
  it("follows the chosen period", () => {
    expect(computeMetrics(EVENTS, 90, NOW)).toMatchObject({ decided: 3, medianHoursToApproval: 48, firstPassRate: 2 / 3 });
  });
  it("counts only the first approval", () => {
    const again = [...EVENTS, event(5, "rereview_opened", "2026-12-27T12:00"), event(5, "approved", "2026-12-27T13:00")];
    expect(computeMetrics(again, 30, NOW).decided).toBe(2);
  });
  it("has no medians without approvals", () => {
    expect(computeMetrics([], 30, NOW)).toMatchObject({ decided: 0, medianHoursToApproval: null, medianHoursWaiting: null, medianRounds: null, firstPassRate: null, topRules: [] });
  });
});

it("leaves out time with the submitter and time after approval", () => {
  expect(hoursWaitingOnCompliance(EVENTS.filter(({ assetId }) => assetId === 1))).toBe(34);
  expect(hoursWaitingOnCompliance([])).toBe(0);
});

describe("getDashboard", () => {
  beforeEach(resetDatabase);
  afterAll(closeDb);
  it("reads events from the database", async () => {
    await db().query("INSERT INTO assets (title, product, channel, submitter_name, launch_date) VALUES ('Spring ad', 'personal_loan', 'web', 'Maya Chen', '2027-01-15')");
    const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000);
    await logEvent(db(), { actor: staff("maya"), assetId: 1, type: "submitted", detail: { version: 1 }, at: ago(10) });
    await logEvent(db(), { actor: staff("priya"), assetId: 1, type: "finding_dismissed", detail: { findingId: 7, ruleId: "urgency" }, at: ago(5) });
    await logEvent(db(), { actor: staff("priya"), assetId: 1, type: "approved", detail: { version: 1 }, at: ago(4) });
    await logEvent(db(), { actor: staff("ruth"), type: "rate_changed", detail: { rateId: "loan_apr" } });
    const { metrics, ads, reviewers } = await getDashboard(30);
    expect(ads).toMatchObject([{ ref: "CP-1001", reviewer: "Priya Shah", partner: null, firstTime: 1, versions: 0, findings: 0 }]);
    expect(reviewers).toEqual(["Priya Shah"]);
    // Filtering the ads filters every number, but still offers every reviewer.
    expect(await getDashboard(30, { product: "credit_card" })).toMatchObject({ metrics: { decided: 0, topRules: [] }, ads: [], reviewers: ["Priya Shah"] });
    expect((await getDashboard(30, { source: "internal", reviewer: "Priya Shah" })).ads).toHaveLength(1);
    expect(metrics).toMatchObject({ decided: 1, medianRounds: 1, firstPassRate: 1, topRules: [{ ruleId: "urgency", count: 1, dismissedRate: 1 }] });
    expect(metrics.medianHoursToApproval).toBeCloseTo(6, 3);
  });
});
