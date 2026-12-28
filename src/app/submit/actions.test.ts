import { afterAll, beforeEach, expect, it, vi } from "vitest";
import type { CheckInput } from "@/lib/core/types";

const fake = vi.hoisted(() => ({ staff: "maya", checked: [] as CheckInput[] }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: fake.staff }) }) }));
vi.mock("@/lib/checks/rules", () => ({
  matchRates: () => [],
  runRules: (input: CheckInput) => {
    fake.checked.push(input);
    return input.body.includes("No hidden fees")
      ? [{ ruleId: "fee-claim", origin: "rule", severity: "high", location: "body", quote: "No hidden fees", explanation: "e", suggestedFix: "f" }] : [];
  },
}));
vi.mock("@/lib/checks/ai", () => ({ runAiCheck: async () => ({ status: "failed", note: "Daily AI limit reached." }) }));

import { getAsset } from "@/lib/core/assets";
import { closeDb, db, rows } from "@/lib/core/db";
import { resetDatabase } from "@/lib/core/testing";
import { checkDraftAction, submitAdAction } from "./actions";

const ad = { title: "Spring loan email", product: "personal_loan", channel: "email", launchDate: "2027-01-15", body: "No hidden fees.", disclosures: "" };
function form(over: Record<string, string | File> = {}) {
  const data = new FormData();
  for (const [name, value] of Object.entries({ ...ad, ...over })) data.set(name, value);
  return data;
}
const assetCount = async () => (await rows(db(), "SELECT id FROM assets")).length;

beforeEach(async () => { fake.staff = "maya"; fake.checked = []; await resetDatabase(); });
afterAll(closeDb);

it("checks a draft without a title or date, and saves nothing", async () => {
  await db().query("INSERT INTO rates (id, product, label, percents, display, updated_by) VALUES ('loan_apr', 'personal_loan', 'APR', '{8.99}', 'x', 'Ruth'), ('card_apr', 'credit_card', 'APR', '{19.99}', 'x', 'Ruth')");
  const result = await checkDraftAction(form({ title: "", launchDate: "" }));
  expect(result).toMatchObject({ ok: true, data: { status: "rules_only", note: "Daily AI limit reached.", findings: [{ ruleId: "fee-claim" }] } });
  expect(fake.checked[0]).toMatchObject({ source: "internal", rates: [{ id: "loan_apr" }] });
  expect(await assetCount()).toBe(0);
});

it("submits with open findings", async () => {
  expect(await submitAdAction(form())).toEqual({ ok: true, data: { ref: "CP-1001" } });
  const detail = (await getAsset(1))!;
  expect(detail.asset).toMatchObject({ title: ad.title, submitterName: "Maya Chen", status: "in_review" });
  expect(detail.findings).toMatchObject([{ ruleId: "fee-claim", decision: "open" }]);
});

it("names every field that needs attention", async () => {
  const empty = form({ title: "", launchDate: "", body: " " });
  empty.delete("product");
  empty.delete("channel");
  expect(await submitAdAction(empty)).toMatchObject({ ok: false, fields: {
    title: "Give the ad a title.", product: "Choose a product.", channel: "Choose a channel.", launchDate: "Choose a launch date.", body: "Add the ad copy.",
  } });
  expect(await checkDraftAction(form({ image: new File(["<svg/>"], "ad.png") }))).toMatchObject({ ok: false, fields: { image: expect.any(String) } });
  expect(await assetCount()).toBe(0);
});

it("refuses reviewers on the server", async () => {
  fake.staff = "priya";
  expect(await checkDraftAction(form())).toMatchObject({ ok: false });
  expect(await submitAdAction(form())).toMatchObject({ ok: false });
  expect(fake.checked).toEqual([]);
  expect(await assetCount()).toBe(0);
});
