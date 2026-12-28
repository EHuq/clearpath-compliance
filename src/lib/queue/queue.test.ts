import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../checks/rules", () => ({ runRules: () => [], matchRates: () => [] }));

import { parseRef, submitAsset } from "../core/assets";
import { closeDb, db, rows } from "../core/db";
import { AppError } from "../core/errors";
import { torontoDay } from "../core/format";
import { resetDatabase, sampleAd, staff, testPartner } from "../core/testing";
import type { SubmissionInput } from "../core/types";
import { assign, getQueue, listAssets, marketerAds, nextInQueue, prioritise, quickToClear, type QueueItem } from ".";

beforeEach(resetDatabase);
afterAll(closeDb);

const code = (work: Promise<unknown>) => work.then(() => "ok", (error) => (error instanceof AppError ? error.code : String(error)));
const launchIn = (days: number) => torontoDay(new Date(Date.now() + days * 86_400_000));
async function add(over: Partial<SubmissionInput> = {}, actor = staff("maya")) {
  const { ref, versionId } = await submitAsset({ ...sampleAd, launchDate: launchIn(30), ...over }, actor);
  return { id: parseRef(ref)!, ref, versionId };
}
const setStatus = (id: number, status: string) => db().query("UPDATE assets SET status = $2 WHERE id = $1", [id, status]);
const addFinding = (versionId: number, severity: string, quote: string) =>
  db().query("INSERT INTO findings (version_id, rule_id, origin, severity, location, quote, explanation, suggested_fix) VALUES ($1, 'fee-claim', 'rule', $2, 'body', $3, 'e', 'f')", [versionId, severity, quote]);

describe("prioritise", () => {
  const today = "2026-12-28";
  const quiet: Omit<QueueItem, "priority"> = {
    id: 1, ref: "CP-1001", title: "Ad", product: "personal_loan", channel: "web", source: "internal", partnerId: null, partnerName: null,
    submitterName: "Maya Chen", launchDate: "2027-02-01", status: "in_review", assignedTo: null, approvedAt: null,
    submittedAt: new Date("2026-12-28T15:00:00Z"), queuedAt: new Date("2026-12-28T15:00:00Z"),
    versionNumber: 1, checkStatus: "complete", openFindings: { high: 0, medium: 0, low: 3 },
  };
  it("gives a quiet ad no points", () => { expect(prioritise(quiet, today)).toEqual({ score: 0, level: "normal", reasons: [] }); });
  it.each([
    ["2026-12-20", 40, "Launch date passed"], ["2026-12-28", 40, "Launches today"], ["2026-12-29", 40, "Launches tomorrow"],
    ["2026-12-31", 25, "Launches in 3 days"], ["2027-01-01", 10, "Launches in 4 days"], ["2027-01-04", 10, "Launches in 7 days"],
  ])("scores a launch on %s", (launchDate, score, reason) => { expect(prioritise({ ...quiet, launchDate }, today)).toMatchObject({ score, reasons: [reason] }); });
  it("ignores a launch eight days away", () => { expect(prioritise({ ...quiet, launchDate: "2027-01-05" }, today).score).toBe(0); });
  it("counts waiting in Toronto days, up to 15 points", () => {
    // 11 PM on December 27 in Toronto is already December 28 in UTC.
    expect(prioritise({ ...quiet, queuedAt: new Date("2026-12-28T04:00:00Z") }, today)).toMatchObject({ score: 3, reasons: ["Waiting 1 day"] });
    expect(prioritise({ ...quiet, queuedAt: new Date("2026-12-18T15:00:00Z") }, today)).toMatchObject({ score: 15, reasons: ["Waiting 10 days"] });
  });
  it("puts a live ad with an outdated rate first, without counting its past launch", () => {
    expect(prioritise({ ...quiet, status: "needs_rereview", launchDate: "2026-12-01" }, today)).toEqual({ score: 80, level: "urgent", reasons: ["Live ad with an outdated rate"] });
  });
  it("adds every reason together", () => {
    expect(prioritise({ ...quiet, status: "needs_rereview", launchDate: "2026-12-29", openFindings: { high: 2, medium: 1, low: 0 }, product: "mortgage_prequal", source: "affiliate", queuedAt: new Date("2026-12-24T15:00:00Z") }, today)).toEqual({
      score: 187, level: "urgent",
      reasons: ["Live ad with an outdated rate", "Launches tomorrow", "2 high findings", "1 medium finding", "Mortgage", "Affiliate", "Waiting 4 days"],
    });
  });
  it("is high from 40 and urgent from 70", () => {
    const soon = { ...quiet, launchDate: "2026-12-29" };
    expect(prioritise(soon, today).level).toBe("high");
    expect(prioritise({ ...soon, openFindings: { high: 1, medium: 0, low: 0 } }, today)).toMatchObject({ score: 65, level: "high" });
    expect(prioritise({ ...soon, openFindings: { high: 1, medium: 1, low: 0 } }, today)).toMatchObject({ score: 75, level: "urgent" });
  });
});

describe("the queue", () => {
  it("holds only ads waiting on compliance, most urgent first", async () => {
    const quiet = await add();
    const soon = await add({ launchDate: launchIn(1) });
    const live = await add({ launchDate: launchIn(-5) });
    await setStatus(live.id, "needs_rereview");
    for (const status of ["changes_requested", "approved", "withdrawn"]) await setStatus((await add()).id, status);
    expect((await getQueue()).map(({ ref }) => ref)).toEqual([live.ref, soon.ref, quiet.ref]);
  });
  it("breaks ties by launch date, then age", async () => {
    const [first, second, earlier] = [await add(), await add(), await add({ launchDate: launchIn(20) })];
    expect((await getQueue()).map(({ ref }) => ref)).toEqual([earlier.ref, first.ref, second.ref]);
  });
  it("counts open findings on the latest version only", async () => {
    const { id, versionId } = await add();
    await addFinding(versionId, "high", "old");
    const { rows: [latest] } = await db().query("INSERT INTO versions (asset_id, number, body, created_by, check_started_at) VALUES ($1, 2, 'New', 'Maya Chen', now() - interval '5 minutes') RETURNING id", [id]);
    await addFinding(latest.id, "medium", "a");
    await addFinding(latest.id, "low", "b");
    await db().query("UPDATE findings SET decision = 'accepted', decided_by = 'Priya Shah', decided_at = now() WHERE quote = 'b'");
    expect(await getQueue()).toMatchObject([{ versionNumber: 2, checkStatus: "rules_only", openFindings: { high: 0, medium: 1, low: 0 } }]);
  });
  it("filters by person, and offers a reviewer their own ads before unassigned ones", async () => {
    const urgent = await add({ launchDate: launchIn(0) });
    const mine = await add();
    const theirs = await add({ launchDate: launchIn(0) });
    await assign(mine.id, "priya", staff("ruth"));
    await assign(theirs.id, "daniel", staff("ruth"));
    expect((await getQueue({ assignedTo: "priya" })).map(({ ref }) => ref)).toEqual([mine.ref]);
    expect((await getQueue({ assignedTo: null })).map(({ ref }) => ref)).toEqual([urgent.ref]);
    expect(await nextInQueue("priya", 0)).toBe(mine.ref);
    expect(await nextInQueue("priya", mine.id)).toBe(urgent.ref);
    await setStatus(urgent.id, "approved");
    expect(await nextInQueue("priya", mine.id)).toBeNull();
  });
});

describe("assigning", () => {
  it("records who it went to, once", async () => {
    const { id } = await add();
    await assign(id, "daniel", staff("priya"));
    await assign(id, "daniel", staff("priya"));
    await assign(id, null, staff("priya"));
    expect(await rows(db(), "SELECT actor_name, detail FROM events WHERE type = 'assigned' ORDER BY id")).toEqual([
      { actorName: "Priya Shah", detail: { to: "Daniel Ortiz" } }, { actorName: "Priya Shah", detail: { to: null } },
    ]);
  });
  it("refuses the wrong role, person, ad or status", async () => {
    const { id } = await add();
    expect(await code(assign(id, "priya", staff("maya")))).toBe("forbidden");
    expect(await code(assign(id, "maya", staff("priya")))).toBe("invalid");
    expect(await code(assign(id, "nobody", staff("priya")))).toBe("invalid");
    expect(await code(assign(999, "priya", staff("priya")))).toBe("not_found");
    await setStatus(id, "approved");
    expect(await code(assign(id, "priya", staff("priya")))).toBe("wrong_status");
  });
});

it("shows marketers their ads that need changes first, without affiliate ads", async () => {
  await add({ launchDate: launchIn(1) });
  const later = await add({ launchDate: launchIn(9) });
  const sooner = await add({ launchDate: launchIn(8) });
  const partnerAd = await add({}, await testPartner("Partner A"));
  for (const { id } of [later, sooner, partnerAd]) await setStatus(id, "changes_requested");
  await setStatus((await add()).id, "approved");
  expect((await marketerAds()).map(({ ref }) => ref)).toEqual([sooner.ref, later.ref, "CP-1001"]);
});

it("puts a marketer's live ads with an outdated rate among those they can act on", async () => {
  const reviewing = await add({ launchDate: launchIn(1) });
  const outdated = await add({ launchDate: launchIn(9) });
  await setStatus(outdated.id, "needs_rereview");
  expect((await marketerAds()).map(({ ref }) => ref)).toEqual([outdated.ref, reviewing.ref]);
});

it("calls an ad quick to clear only when it is in review, checked and has nothing open", () => {
  const clean = { status: "in_review", checkStatus: "complete", openFindings: { high: 0, medium: 0, low: 0 } } as const;
  expect(quickToClear(clean)).toBe(true);
  expect(quickToClear({ ...clean, checkStatus: "rules_only" })).toBe(true);
  expect(quickToClear({ ...clean, checkStatus: "pending" })).toBe(false);
  expect(quickToClear({ ...clean, status: "needs_rereview" })).toBe(false);
  expect(quickToClear({ ...clean, openFindings: { high: 0, medium: 0, low: 1 } })).toBe(false);
});

describe("the register", () => {
  it("searches titles, submitters and exact refs, taking symbols literally", async () => {
    await add({ title: "Save 50% today" });
    await add({ title: "Save 500 today" }, await testPartner("Penny Reviews"));
    const refs = async (q: string) => (await listAssets({ q })).items.map(({ ref }) => ref);
    expect(await refs("50%")).toEqual(["CP-1001"]);
    expect(await refs("penny")).toEqual(["CP-1002"]);
    expect(await refs(" cp-1002 ")).toEqual(["CP-1002"]);
    expect(await refs("\\")).toEqual([]);
    expect(await refs("")).toEqual(["CP-1002", "CP-1001"]);
  });
  it("combines filters and ignores unknown values", async () => {
    const partner = await testPartner("Partner A");
    await add({ product: "credit_card", channel: "email" });
    await add({ product: "credit_card" }, partner);
    expect((await listAssets({ product: "credit_card", partnerId: partner.partnerId })).items).toMatchObject([{ ref: "CP-1002" }]);
    expect((await listAssets({ channel: "email", status: "in_review" })).total).toBe(1);
    expect((await listAssets({ status: "approved" })).total).toBe(0);
    expect((await listAssets({ status: "nonsense" as never, product: "x" as never, partnerId: NaN, page: NaN })).total).toBe(2);
  });
  it("pages by 25 and stays in range", async () => {
    for (let i = 0; i < 26; i++) await add();
    expect(await listAssets({})).toMatchObject({ total: 26, page: 1, pages: 2, items: { length: 25 } });
    expect(await listAssets({ page: 99 })).toMatchObject({ page: 2, items: [{ ref: "CP-1001" }] });
    expect((await listAssets({ page: -1 })).page).toBe(1);
  });
});
