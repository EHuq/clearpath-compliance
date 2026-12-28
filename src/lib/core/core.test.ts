import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { NewFinding } from "./types";

// The checks belong to other tickets. Here they return whatever a test sets.
const fake = vi.hoisted(() => ({ rules: [] as NewFinding[], ai: { status: "complete", findings: [], cached: false } as import("../checks/ai").AiResult }));
vi.mock("../checks/rules", () => ({ runRules: () => fake.rules, matchRates: (text: string, rates: { id: string; percents: number[] }[]) => rates.filter((rate) => text.includes(String(rate.percents[0]))).map((rate) => rate.id) }));
vi.mock("../checks/ai", () => ({ runAiCheck: async () => fake.ai }));

import { assertCan, can, PERMISSIONS } from "./actors";
import { assetRef, getAsset, getImage, parseRef, readImage, submitAsset, submitRevision, withdrawAsset } from "./assets";
import { effectiveCheckStatus, finishChecks, mergeFindings, retryChecks } from "./checks";
import { closeDb, db, rows } from "./db";
import { AppError, toResult } from "./errors";
import { resetDatabase, sampleAd, staff, testPartner } from "./testing";
import { contentSchema, submissionSchema, type Actor } from "./types";

const finding = (over: Partial<NewFinding> = {}): NewFinding => ({ ruleId: "fee-claim", origin: "rule", severity: "high", location: "body", quote: "No hidden fees", explanation: "e", suggestedFix: "f", ...over });
const code = (work: Promise<unknown>) => work.then(() => "ok", (error) => (error instanceof AppError ? error.code : String(error)));
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("rest")]);
const events = async () => (await rows<{ type: string }>(db(), "SELECT type FROM events ORDER BY id")).map((event) => event.type);

beforeEach(async () => { fake.rules = []; fake.ai = { status: "complete", findings: [], cached: false }; await resetDatabase(); });
afterAll(closeDb);

/** Submits an ad and sends it back, so it can be revised. */
async function sentBack(actor: Actor = staff("maya")) {
  const saved = await submitAsset(sampleAd, actor);
  await db().query("UPDATE assets SET status = 'changes_requested'");
  return { ...saved, id: parseRef(saved.ref)! };
}
const revision = { body: "New copy", disclosures: "", changeNote: "Rewrote it", keepImage: true };

describe("permissions", () => {
  it("lets a lead do everything", () => {
    for (const permission of Object.values(PERMISSIONS).flat()) expect(can(staff("ruth"), permission)).toBe(true);
  });
  it("keeps submitting and approving apart for everyone else", () => {
    for (const id of ["maya", "priya", "daniel"] as const) expect(can(staff(id), "asset.submit") && can(staff(id), "asset.decide")).toBe(false);
  });
  it("limits rates to the lead and refuses the system", () => {
    expect(can(staff("ruth"), "rate.edit")).toBe(true);
    expect(() => assertCan(staff("priya"), "rate.edit")).toThrow(AppError);
    expect(can({ kind: "system", name: "ClearPath" }, "asset.submit")).toBe(false);
  });
});

describe("submitting", () => {
  it("saves the ad, version, findings, linked rate and event together", async () => {
    fake.rules = [finding()];
    await db().query("INSERT INTO rates (id, product, label, percents, display, updated_by) VALUES ('loan_apr', 'personal_loan', 'APR', '{8.99,29.99}', 'x', 'Ruth')");
    const { ref } = await submitAsset({ ...sampleAd, body: "From 8.99% APR. No hidden fees" }, staff("maya"));
    const detail = (await getAsset(parseRef(ref)!))!;
    expect(detail.asset).toMatchObject({ ref: "CP-1001", status: "in_review", source: "internal", launchDate: "2027-01-15" });
    expect(detail.versions).toMatchObject([{ number: 1, checkStatus: "pending", hasImage: false }]);
    expect(detail.findings).toMatchObject([{ ruleId: "fee-claim", decision: "open", prior: null }]);
    expect(await rows(db(), "SELECT rate_id FROM asset_rates")).toEqual([{ rateId: "loan_apr" }]);
    expect(await events()).toEqual(["submitted"]);
  });
  it("refuses reviewers", async () => { expect(await code(submitAsset(sampleAd, staff("priya")))).toBe("forbidden"); });
  it("saves nothing when a step fails", async () => {
    fake.rules = [finding({ severity: "terrible" as never })];
    await expect(submitAsset(sampleAd, staff("maya"))).rejects.toThrow();
    expect(await rows(db(), "SELECT id FROM assets")).toEqual([]);
  });
  it("files a partner's ad under that partner, whatever channel was sent", async () => {
    const partner = await testPartner("Partner A");
    await submitAsset({ ...sampleAd, channel: "email" }, partner);
    expect((await getAsset(1))!.asset).toMatchObject({ partnerId: partner.partnerId, channel: "affiliate_page", source: "affiliate" });
  });
});

describe("partner isolation", () => {
  it("hides ads and images from other partners", async () => {
    const [a, b] = [await testPartner("Partner A"), await testPartner("Partner B")];
    const { versionId } = await submitAsset({ ...sampleAd, image: { data: png, type: "image/png" } }, a);
    expect(await getAsset(1, b)).toBeNull();
    expect(await getImage(versionId, b)).toBeNull();
    expect((await getImage(versionId, a))!.type).toBe("image/png");
    await db().query("UPDATE assets SET status = 'changes_requested'");
    expect(await code(submitRevision(1, versionId, revision, b))).toBe("not_found");
    expect(await code(withdrawAsset(1, b))).toBe("not_found");
    expect(await code(withdrawAsset(1, staff("maya")))).toBe("forbidden");
  });
  it("lets a lead revise and withdraw a partner's ad, under the lead's name", async () => {
    const { id, versionId } = await sentBack(await testPartner("Partner A"));
    expect(await code(submitRevision(id, versionId, revision, staff("maya")))).toBe("forbidden");
    await submitRevision(id, versionId, revision, staff("ruth"));
    expect((await getAsset(id))!.versions[0].createdBy).toBe("Ruth Adler");
    expect(await code(withdrawAsset(id, staff("ruth")))).toBe("ok");
  });
});

describe("revising", () => {
  it("adds a version, returns the ad to review and shows an earlier dismissal", async () => {
    fake.rules = [finding()];
    const { id, versionId } = await sentBack();
    await db().query("UPDATE findings SET decision = 'dismissed', decision_reason = 'True today', decided_by = 'Priya Shah', decided_at = now()");
    fake.rules = [finding({ quote: "no  hidden fees" })];
    await submitRevision(id, versionId, revision, staff("maya"));
    const { asset, versions, findings } = (await getAsset(id))!;
    expect(asset.status).toBe("in_review");
    expect(versions.map((version) => version.number)).toEqual([2, 1]);
    expect(findings.find((item) => item.versionId === versions[0].id)).toMatchObject({ decision: "open", prior: { reason: "True today", by: "Priya Shah", versionNumber: 1 } });
  });
  it("refuses stale, unchanged and out-of-turn revisions", async () => {
    const { id, versionId } = await sentBack();
    expect(await code(submitRevision(id, versionId, { ...revision, body: sampleAd.body, disclosures: sampleAd.disclosures }, staff("maya")))).toBe("invalid");
    expect(await code(submitRevision(id, versionId, revision, staff("maya")))).toBe("ok");
    expect(await code(submitRevision(id, versionId, revision, staff("maya")))).toBe("stale");
    const [latest] = (await getAsset(id))!.versions;
    expect(await code(submitRevision(id, latest.id, { ...revision, body: "Again" }, staff("maya")))).toBe("wrong_status");
  });
  it("lets only one of two simultaneous revisions through", async () => {
    const { id, versionId } = await sentBack();
    const results = await Promise.all(["One", "Two"].map((body) => code(submitRevision(id, versionId, { ...revision, body }, staff("maya")))));
    expect(results.sort()).toEqual(["ok", "stale"]);
  });
  it("carries an image forward or removes it", async () => {
    const { versionId } = await submitAsset({ ...sampleAd, image: { data: png, type: "image/png" } }, staff("maya"));
    await db().query("UPDATE assets SET status = 'changes_requested'");
    const next = await submitRevision(1, versionId, revision, staff("maya"));
    expect((await getAsset(1))!.versions[0].hasImage).toBe(true);
    await db().query("UPDATE assets SET status = 'changes_requested'");
    await submitRevision(1, next.versionId, { ...revision, keepImage: false }, staff("maya"));
    expect((await getAsset(1))!.versions[0].hasImage).toBe(false);
  });
});

describe("the AI half of a check", () => {
  it("saves AI findings once", async () => {
    fake.ai = { status: "complete", cached: false, findings: [finding({ origin: "ai", ruleId: "misleading-overall" })] };
    const { versionId } = await submitAsset(sampleAd, staff("maya"));
    await finishChecks(versionId);
    await finishChecks(versionId);
    const { versions, findings } = (await getAsset(1))!;
    expect(versions[0].checkStatus).toBe("complete");
    expect(findings).toHaveLength(1);
    expect(await events()).toEqual(["submitted", "check_completed"]);
  });
  it("falls back to rules only, and a reviewer can retry", async () => {
    fake.ai = { status: "failed", note: "Daily AI limit reached." };
    const { versionId } = await submitAsset(sampleAd, staff("maya"));
    expect(await code(retryChecks(versionId, staff("priya")))).toBe("wrong_status");
    await finishChecks(versionId);
    expect((await getAsset(1))!.versions[0]).toMatchObject({ checkStatus: "rules_only", checkNote: "Daily AI limit reached." });
    expect(await code(retryChecks(versionId, staff("maya")))).toBe("forbidden");
    expect(await code(retryChecks(versionId, staff("priya")))).toBe("ok");
    expect((await getAsset(1))!.versions[0].checkStatus).toBe("pending");
  });
  it("treats a pending check as rules only after two minutes", () => {
    const checkStartedAt = new Date(0);
    expect(effectiveCheckStatus({ checkStatus: "pending", checkStartedAt }, new Date(119_000))).toBe("pending");
    expect(effectiveCheckStatus({ checkStatus: "pending", checkStartedAt }, new Date(121_000))).toBe("rules_only");
    expect(effectiveCheckStatus({ checkStatus: "complete", checkStartedAt }, new Date(121_000))).toBe("complete");
  });
  it("drops AI repeats of a rule finding and sorts by severity", () => {
    const merged = mergeFindings([finding({ severity: "low", ruleId: "urgency", quote: "act now" }), finding()], [finding({ origin: "ai", quote: "hidden fees" }), finding({ origin: "ai", ruleId: "testimonial", severity: "medium" })]);
    expect(merged.map((item) => item.ruleId)).toEqual(["fee-claim", "testimonial", "urgency"]);
  });
});

describe("input", () => {
  it("stores line breaks one way, whatever the browser sends", () => {
    expect(contentSchema.parse({ body: " a\r\nb\rc\n", disclosures: "d\r\n\r\ne" })).toEqual({ body: "a\nb\nc", disclosures: "d\n\ne" });
  });
  it("reads refs strictly", () => {
    expect(parseRef(assetRef(7))).toBe(7);
    for (const bad of ["CP-1000", "CP-0999", "1001", "CP-1001x", ""]) expect(parseRef(bad)).toBeNull();
  });
  it("judges images by content", async () => {
    expect(await readImage(null)).toBeUndefined();
    expect((await readImage(new File([png], "ad.txt")))!.type).toBe("image/png");
    expect(await code(readImage(new File(["<svg/>"], "ad.png", { type: "image/png" })))).toBe("invalid");
    expect(await code(readImage(new File([new Uint8Array(3 * 1024 * 1024 + 1)], "big.png")))).toBe("invalid");
  });
  it("turns expected errors into messages and rethrows the rest", async () => {
    expect(await toResult(async () => submissionSchema.parse({ ...sampleAd, title: "" }))).toMatchObject({ ok: false, fields: { title: "Give the ad a title." } });
    await expect(toResult(async () => { throw new Error("bug"); })).rejects.toThrow("bug");
  });
});

it("locks the audit trail and submitted content", async () => {
  await submitAsset(sampleAd, staff("maya"));
  for (const sql of ["UPDATE events SET type = 'x'", "DELETE FROM events", "TRUNCATE events CASCADE", "UPDATE versions SET body = 'x'", "DELETE FROM versions"]) {
    await expect(db().query(sql)).rejects.toThrow("cannot be changed or deleted");
  }
});
