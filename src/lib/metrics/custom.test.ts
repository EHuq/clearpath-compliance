import { describe, expect, it } from "vitest";
import { adsCsv, computeCustom, metricName, metricNote, sortBy, type AdFact } from "./custom";
import { encodeLayout, layoutSchema, parseLayout } from "./layout";
import { DEFAULT_LAYOUT, EXAMPLES, newMetric } from "./sections";

const SINCE = Date.parse("2026-12-01T05:00:00Z");
const ad = (id: number, change: Partial<AdFact> = {}): AdFact => ({
  id, ref: `CP-${1000 + id}`, title: `Ad ${id}`, status: "approved", product: "personal_loan", channel: "email", partner: null, submitter: "Maya Chen", reviewer: "Priya Shah",
  submittedAt: new Date("2026-12-08T15:00:00Z"), approvedAt: new Date("2026-12-09T15:00:00Z"), launchDate: "2026-12-20", hoursToApproval: 24, hoursWaiting: 20, waitingHours: null,
  versions: 1, findings: 2, highFindings: 1, openFindings: 0, decided: 2, dismissed: 0, leadDays: 12, firstTime: 1, ...change,
});
const ADS = [
  ad(1),
  ad(2, { hoursToApproval: 72, versions: 3, firstTime: 0, channel: "social", findings: 6, decided: 8, dismissed: 5 }),
  ad(3, { hoursToApproval: 48, channel: "social", partner: "BorrowBright Blog" }),
  ad(4, { status: "in_review", approvedAt: null, hoursToApproval: null, firstTime: null, waitingHours: 30, channel: "web", decided: 0 }),
  // Submitted before the period, approved in it.
  ad(5, { submittedAt: new Date("2026-11-20T15:00:00Z"), hoursToApproval: 480, versions: 2, firstTime: 0 }),
];
const values = (metric: Parameters<typeof newMetric>[0]) => computeCustom(newMetric(metric), ADS, SINCE).groups.map(({ label, value }) => [label, value]);
const one = (metric: Parameters<typeof newMetric>[0]) => computeCustom(newMetric({ group: null, ...metric }), ADS, SINCE).value;

describe("computeCustom", () => {
  it("counts the ads the scope asks for", () => {
    expect(["submitted", "approved", "open", "all"].map((scope) => one({ scope: scope as "all" }))).toEqual([4, 4, 1, 5]);
  });
  it("calculates over ads that have a value", () => {
    const measure = "hoursToApproval" as const;
    expect((["median", "average", "total", "lowest", "highest"] as const).map((calculation) => one({ measure, calculation, scope: "all" }))).toEqual([60, 156, 624, 24, 480]);
    expect(one({ measure, scope: "open" })).toBeNull();
  });
  it("weighs shares properly", () => {
    expect(one({ measure: "firstTime", scope: "all" })).toBe(0.5);
    expect(one({ measure: "dismissedShare", scope: "submitted" })).toBe(5 / 12);
  });
  it("groups and orders, with empty groups last", () => {
    const metric = { measure: "hoursToApproval", scope: "all", group: "channel" } as const;
    expect(values(metric)).toEqual([["Email", 252], ["Social", 60], ["Website", null]]);
    expect(values({ ...metric, order: "low" })).toEqual([["Social", 60], ["Email", 252], ["Website", null]]);
    expect(values({ scope: "all", group: "submittedWeek" })).toEqual([["Week of Nov 16", 1], ["Week of Dec 7", 4]]);
  });
  it("narrows by any field and by a number", () => {
    expect(one({ scope: "all", where: { source: "affiliate" } })).toBe(1);
    expect(one({ scope: "all", where: { source: "partner:BorrowBright Blog", channel: "email" } })).toBe(0);
    expect(one({ scope: "all", limit: { of: "versions", is: "least", value: 2 } })).toBe(2);
  });
  it("names a metric from its choices", () => {
    const metric = newMetric({ measure: "hoursToApproval", scope: "approved", where: { product: "credit_card" }, limit: { of: "versions", is: "least", value: 2 } });
    expect(metricName(metric)).toBe("Median time to approval by channel");
    expect(metricName({ ...metric, name: "Slow cards" })).toBe("Slow cards");
    expect(metricNote(metric, 30)).toBe("Ads first approved in the last 30 days. Only: Credit card, at least 2 versions");
  });
});

it("sorts numbers as numbers and leaves empty cells last", () => {
  expect(sortBy([9, null, 10, 2], (value) => value, true)).toEqual([10, 9, 2, null]);
  expect(sortBy([9, null, 10, 2], (value) => value, false)).toEqual([2, 9, 10, null]);
});

it("writes a CSV that is safe to open in a spreadsheet", () => {
  expect(adsCsv([ad(1, { title: '=1+1, "now"' })], ["versions", "hoursToApproval"])).toBe('Ref,Title,Versions,Time to approval (hours)\r\nCP-1001,"\'=1+1, ""now""",1,24');
});

describe("the saved setup", () => {
  it("survives a round trip", () => {
    const layout = { ...DEFAULT_LAYOUT, sections: ["ads" as const, "flow" as const], metrics: EXAMPLES.map(([name, choices], index) => newMetric({ ...choices, id: String(index), name })) };
    expect(parseLayout(encodeLayout(layout))).toEqual(layout);
  });
  it("falls back when it is missing or damaged", () => {
    expect([undefined, "", "nonsense", encodeLayout(DEFAULT_LAYOUT).slice(5)].map(parseLayout)).toEqual([null, null, null, null]);
  });
  it("refuses too many metrics, and names too long to keep", () => {
    const many = (count: number, name = "") => ({ ...DEFAULT_LAYOUT, metrics: Array.from({ length: count }, (_, index) => newMetric({ id: String(index), name })) });
    expect(layoutSchema.safeParse(many(12)).success).toBe(true);
    expect(layoutSchema.safeParse(many(13)).success).toBe(false);
    const noise = (index: number) => Array.from({ length: 60 }, (_, at) => String.fromCodePoint(0x4e00 + ((index * 7919 + at * 104729) % 20000))).join("");
    expect(() => encodeLayout({ ...DEFAULT_LAYOUT, metrics: Array.from({ length: 12 }, (_, index) => newMetric({ id: String(index), name: noise(index), where: { source: noise(index + 50) } })) })).toThrow("no room");
  });
});
