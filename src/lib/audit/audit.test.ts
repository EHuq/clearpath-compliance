import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { submitAsset } from "../core/assets";
import { closeDb, db } from "../core/db";
import { logEvent } from "../core/events";
import { resetDatabase, sampleAd, staff } from "../core/testing";
import type { AuditEvent, EventType } from "../core/types";
import { csvCell, describeEvent, EVENT_LABEL, exportEvents, listEvents, parseAuditQuery } from "./index";

vi.mock("next/headers", () => ({ cookies: async () => new Map() }));
import { GET } from "@/app/api/export/route";

beforeEach(resetDatabase);
afterAll(closeDb);

const log = (type: EventType, over: Partial<Parameters<typeof logEvent>[1]> = {}) => logEvent(db(), { actor: staff("priya"), type, ...over });
const types = async (...args: Parameters<typeof listEvents>) => (await listEvents(...args)).events.map((event) => event.type);
/** Data rows, without the header. */
const lines = (csv: string) => csv.trim().split("\r\n").slice(1);

describe("filters", () => {
  it("filters by ad, action and person, and the export matches", async () => {
    await submitAsset(sampleAd, staff("maya"));
    await submitAsset(sampleAd, staff("maya"));
    await log("assigned", { assetId: 2, detail: { to: "priya" } });
    await log("partner_added", { actor: staff("ruth"), detail: { name: "Partner A" } });
    for (const [query, expected] of [
      [{}, ["partner_added", "assigned", "submitted", "submitted"]],
      [{ ad: "CP-1002" }, ["assigned", "submitted"]],
      [{ ad: "CP-1002", action: "submitted" }, ["submitted"]],
      [{ person: "Maya Chen" }, ["submitted", "submitted"]],
      [{ ad: "CP-1999" }, []],
    ] as const) {
      const filter = parseAuditQuery(query);
      expect(await types(filter)).toEqual(expected);
      const exported = lines(await exportEvents(filter));
      expect(exported).toHaveLength(expected.length);
      [...expected].reverse().forEach((type, index) => expect(exported[index]).toContain(`"${EVENT_LABEL[type]}"`));
    }
  });
  it("treats dates as whole Toronto days, in winter and summer", async () => {
    await log("approved", { at: new Date("2026-12-10T04:59:59Z") }); // Dec 9, 11:59 PM
    await log("submitted", { at: new Date("2026-12-10T05:00:00Z") }); // Dec 10, midnight
    await log("revised", { at: new Date("2026-12-11T04:59:59Z") }); // Dec 10, 11:59 PM
    await log("withdrawn", { at: new Date("2026-12-11T05:00:00Z") }); // Dec 11, midnight
    expect(await types({ from: "2026-12-10", to: "2026-12-10" })).toEqual(["revised", "submitted"]);
    await log("assigned", { at: new Date("2026-07-02T03:59:59Z") }); // Jul 1, 11:59 PM
    expect(await types({ from: "2026-07-01", to: "2026-07-01" })).toEqual(["assigned"]);
  });
  it("refuses bad values instead of ignoring them", async () => {
    for (const query of <Record<string, string>[]>[{ ad: "banana" }, { action: "toString" }, { from: "2026-02-31" }, { from: "2026-12-10", to: "2026-12-01" }]) {
      expect(() => parseAuditQuery(query)).toThrow();
      expect((await GET(new Request(`http://test/api/export?${new URLSearchParams(query)}`))).status).toBe(400);
    }
  });
});

describe("paging", () => {
  it("orders by time and does not shift when events are added", async () => {
    // Written newest first, so the id order is the opposite of the time order.
    for (let i = 0; i < 120; i++) await log("assigned", { detail: { n: i }, at: new Date(Date.UTC(2026, 10, 1) - i * 60_000) });
    const seen: unknown[] = [];
    let before: number | undefined;
    for (let page = 0; page < 3; page++) {
      const { events, next } = await listEvents({}, before);
      seen.push(...events.map((event) => event.detail.n));
      before = next ?? undefined;
      await log("approved");
    }
    expect(before).toBeUndefined();
    expect(seen).toEqual(Array.from({ length: 120 }, (_, i) => i));
  });
});

describe("export", () => {
  it("never exports a cell that a spreadsheet would run as a formula", async () => {
    for (const start of ["=", "+", "-", "@", "\t", "\r"]) expect(csvCell(`${start}1+1`)).toBe(`"'${start}1+1"`);
    expect(csvCell('say "hi", now')).toBe('"say ""hi"", now"');
    expect(csvCell(null)).toBe('""');

    const formula = '=HYPERLINK("http://bad.example")';
    await submitAsset({ ...sampleAd, title: formula }, staff("maya"));
    await log("finding_dismissed", { assetId: 1, detail: { ruleId: "approval-claim", severity: "high", quote: formula, reason: "@SUM(A1)" } });
    const csv = await (await GET(new Request("http://test/api/export"))).text();
    expect(csv).toContain(`"'=HYPERLINK(""http://bad.example"")"`);
    expect(csv).toContain(`"'@SUM(A1)"`);
    expect(csv).not.toMatch(/(^|,)"?[=+\-@\t]/m);
  });
  it("gives the version number and the agreed columns", async () => {
    await submitAsset(sampleAd, staff("maya"));
    const [header, row] = (await exportEvents({})).split("\r\n");
    expect(header).toBe('"time","ad","title","version","person","role","action","description","reason","quote"');
    expect(row).toMatch(/^"\d{4}-\d\d-\d\dT[\d:.]+Z","CP-1001","Spring loan email","1","Maya Chen","marketer","Submitted"/);
  });
  it("refuses more than 10,000 rows", async () => {
    await db().query("INSERT INTO events (actor_kind, actor_name, actor_role, type) SELECT 'system', 'ClearPath', 'system', 'approved' FROM generate_series(1, 10000)");
    expect(lines(await exportEvents({}))).toHaveLength(10_000);
    await log("approved");
    await expect(exportEvents({})).rejects.toThrow("date range");
  });
});

describe("descriptions", () => {
  const event = (type: string, detail: Record<string, unknown> = {}) => ({ type, detail }) as AuditEvent;
  it("writes plain sentences", () => {
    expect(describeEvent(event("finding_dismissed", { severity: "high", ruleId: "approval-claim", reason: "evidence on file" }))).toMatch(/^Dismissed a high finding \(.+\): evidence on file$/);
    expect(describeEvent(event("assigned", { to: "daniel" }))).toBe("Assigned the ad to Daniel Ortiz");
    expect(describeEvent(event("approved", { version: 2, withoutAi: true }))).toBe("Approved version 2 without the AI check");
  });
  it("copes with missing detail and unknown types", () => {
    for (const type of [...Object.keys(EVENT_LABEL), "something_new"]) expect(describeEvent(event(type))).not.toMatch(/undefined|null|  /);
  });
});
