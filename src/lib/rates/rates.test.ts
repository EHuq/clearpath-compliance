import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckInput, NewFinding } from "../core/types";

// A small stand-in for the rule engine, so these tests do not depend on A1: flags each percentage missing from the library.
vi.mock("../checks/rules", () => {
  const stated = (text: string) => [...text.matchAll(/(\d+(?:\.\d+)?)%/g)];
  return {
    runRules: ({ body, rates }: CheckInput): NewFinding[] => stated(body)
      .filter((match) => !rates.some((rate) => rate.percents.includes(Number(match[1]))))
      .map((match) => ({ ruleId: "rate-not-in-library", origin: "rule", severity: "high", location: "body", quote: match[0], explanation: "Not a current rate.", suggestedFix: `Use ${rates.map((rate) => rate.display).join(" or ")}` })),
    matchRates: (text: string, rates: CheckInput["rates"]) => rates.filter((rate) => rate.percents.every((value) => stated(text).some((match) => Number(match[1]) === value))).map((rate) => rate.id),
  };
});
vi.mock("../checks/ai", () => ({ runAiCheck: async () => ({ status: "failed", note: "Off in tests" }) }));

import { getAsset, parseRef, submitAsset } from "../core/assets";
import { closeDb, db, rows } from "../core/db";
import { AppError } from "../core/errors";
import { resetDatabase, sampleAd, staff, testPartner } from "../core/testing";
import type { Actor, AssetStatus } from "../core/types";
import { changeRate, getRate, rateImpact } from "./index";

const ruth = staff("ruth");
const next = { percents: [9.49, 29.99], display: "9.49% to 29.99% APR" };
const code = (work: Promise<unknown>) => work.then(() => "ok", (error) => (error instanceof AppError ? error.code : error.name));
const status = async (id: number) => (await getAsset(id))!.asset.status;

async function ad(body: string, to: AssetStatus, actor: Actor = staff("maya")): Promise<number> {
  const id = parseRef((await submitAsset({ ...sampleAd, body }, actor)).ref)!;
  await db().query("UPDATE assets SET status = $2, queued_at = now() - interval '5 days' WHERE id = $1", [id, to]);
  return id;
}

beforeEach(async () => {
  await resetDatabase();
  await db().query(`INSERT INTO rates (id, product, label, percents, display, updated_by) VALUES
    ('loan_apr', 'personal_loan', 'Personal loan APR range', '{8.99,29.99}', '8.99% to 29.99% APR', 'Ruth Adler'),
    ('card_apr', 'credit_card', 'Card APR', '{19.99}', '19.99% variable APR', 'Ruth Adler')`);
});
afterAll(closeDb);

describe("rateImpact", () => {
  it("lists ads that quote the rate, in whole or in part, and the partners to contact", async () => {
    const partner = await testPartner("Partner A");
    const whole = await ad("8.99% to 29.99% APR", "approved", partner);
    const part = await ad("From 8.99% APR", "approved");
    const review = await ad("From 8.99% APR", "in_review");
    const waiting = await ad("8.99% to 29.99% APR", "needs_rereview", partner);
    await ad("No rate here", "approved");
    await ad("From 8.99% APR", "withdrawn");
    const impact = await rateImpact("loan_apr");
    expect(impact.live.map(({ id }) => id)).toEqual([whole, part]);
    expect(impact.inReview.map(({ id }) => id)).toEqual([review]);
    expect(impact.alreadyReopened.map(({ id }) => id)).toEqual([waiting]);
    expect(impact.partners).toEqual([{ name: "Partner A", count: 2 }]);
    expect(await code(rateImpact("nope"))).toBe("not_found");
  });
});

describe("changeRate", () => {
  it("reopens exactly the live ads that quote it, with the new rate as the fix", async () => {
    const live = await ad("From 8.99% APR", "approved");
    const other = await ad("No rate here", "approved");
    const review = await ad("From 8.99% APR", "in_review");
    const sentBack = await ad("From 8.99% APR", "changes_requested");
    expect(await changeRate("loan_apr", next, ruth)).toEqual({ reopened: 1 });

    expect(await Promise.all([live, other, review, sentBack].map(status))).toEqual(["needs_rereview", "approved", "in_review", "changes_requested"]);
    const found = async (id: number) => (await getAsset(id))!.findings;
    for (const id of [live, review]) expect(await found(id)).toMatchObject([{ ruleId: "rate-not-in-library", quote: "8.99%", decision: "open", suggestedFix: "Use 9.49% to 29.99% APR" }]);
    for (const id of [other, sentBack]) expect(await found(id)).toEqual([]);
    expect(Date.now() - (await getAsset(live))!.asset.queuedAt.getTime()).toBeLessThan(60_000);
    expect(await getRate("loan_apr")).toMatchObject({ ...next, updatedBy: "Ruth Adler" });
    const detail = { rateId: "loan_apr", from: "8.99% to 29.99% APR", to: next.display };
    expect(await rows(db(), "SELECT type, asset_id, detail FROM events WHERE type <> 'submitted' ORDER BY id")).toEqual([
      { type: "rate_changed", assetId: null, detail: { ...detail, affected: 1 } },
      { type: "rereview_opened", assetId: live, detail },
    ]);
  });

  it("adds a finding when only the wording changes", async () => {
    const live = await ad("8.99% to 29.99% APR", "approved");
    await changeRate("loan_apr", { percents: [8.99, 29.99], display: "8.99% to 29.99% APR with autopay" }, ruth);
    expect((await getAsset(live))!.findings).toMatchObject([{ quote: "", decision: "open", suggestedFix: "Use the current rate: 8.99% to 29.99% APR with autopay." }]);
  });

  it("gives ads already in re-review the newest rate", async () => {
    const live = await ad("From 8.99% APR", "approved");
    await changeRate("loan_apr", next, ruth);
    // The first change broke the partial quote, so a full link stands in for an ad that states the whole range.
    await db().query("INSERT INTO asset_rates VALUES ($1, 'loan_apr')", [live]);
    expect(await changeRate("loan_apr", { percents: [9.99, 29.99], display: "9.99% to 29.99% APR" }, ruth)).toEqual({ reopened: 0 });
    expect((await getAsset(live))!.findings).toMatchObject([{ suggestedFix: "Use 9.99% to 29.99% APR" }]);
  });

  it("reopens a finding that was dismissed under the old rate", async () => {
    const live = await ad("From 8.99% APR", "approved");
    const [{ versionId }] = await rows<{ versionId: number }>(db(), "SELECT id AS version_id FROM versions");
    await db().query(`INSERT INTO findings (version_id, rule_id, origin, severity, location, quote, explanation, suggested_fix, decision, decision_reason, decided_by, decided_at)
      VALUES ($1, 'rate-not-in-library', 'rule', 'high', 'body', '8.99%', 'e', 'f', 'dismissed', 'Matches today', 'Priya Shah', now())`, [versionId]);
    await changeRate("loan_apr", next, ruth);
    expect((await getAsset(live))!.findings).toMatchObject([{ decision: "open", decisionReason: null, suggestedFix: "Use 9.49% to 29.99% APR" }]);
    expect(await rows(db(), "SELECT 1 FROM events WHERE type = 'finding_reopened'")).toHaveLength(1);
  });

  it("refuses other roles, unknown rates, unchanged values and bad input, and saves nothing", async () => {
    const live = await ad("From 8.99% APR", "approved");
    expect(await code(changeRate("loan_apr", next, staff("priya")))).toBe("forbidden");
    expect(await code(changeRate("nope", next, ruth))).toBe("not_found");
    expect(await code(changeRate("loan_apr", { percents: [29.99, 8.99], display: " 8.99% to 29.99% APR " }, ruth))).toBe("invalid");
    for (const percents of [[], [Number.NaN], [-1], [101], [8.9999], [9.99]]) expect(await code(changeRate("loan_apr", { ...next, percents }, ruth))).toBe("ZodError");
    expect(await status(live)).toBe("approved");
    expect(await rows(db(), "SELECT 1 FROM events WHERE type = 'rate_changed'")).toEqual([]);
  });
});
