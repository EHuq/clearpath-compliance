import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { NewFinding } from "../core/types";

const fake = vi.hoisted(() => ({ rules: [] as NewFinding[] }));
vi.mock("../checks/rules", () => ({ runRules: () => fake.rules, matchRates: () => [] }));

import { GET as getImageRoute } from "@/app/api/images/[versionId]/route";
import { checkDraftAction, reviseAction, submitAction, withdrawAction } from "@/app/p/[token]/actions";
import { getAsset, submitAsset, submitRevision } from "../core/assets";
import { closeDb, db, rows } from "../core/db";
import { AppError } from "../core/errors";
import { logEvent } from "../core/events";
import { resetDatabase, sampleAd, staff } from "../core/testing";
import { addPartner, getPartnerByToken, listPartners, partnerActor, partnerAssets, partnerFeedback, partnerLink, rateNotices, replaceLink, type Partner } from "./index";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const lead = staff("ruth");
const code = (work: Promise<unknown>) => work.then(() => "ok", (error) => (error instanceof AppError ? error.code : String(error)));
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("rest")]);
const finding = (over: Partial<NewFinding>): NewFinding => ({ ruleId: "fee-claim", origin: "rule", severity: "high", location: "body", quote: "q", explanation: "e", suggestedFix: "f", ...over });
const form = (fields: Record<string, string>) => { const data = new FormData(); for (const [key, value] of Object.entries(fields)) data.set(key, value); return data; };
const adForm = { title: "Partner ad", product: "personal_loan", launchDate: "2027-02-01", body: "Our copy", disclosures: "" };

let a: Partner;
let b: Partner;
beforeEach(async () => {
  fake.rules = [];
  await resetDatabase();
  a = await addPartner({ name: "Partner A", contactEmail: "a@partner.example" }, lead);
  b = await addPartner({ name: "Partner B", contactEmail: "b@partner.example" }, lead);
});
afterAll(closeDb);

/** Records a decision the way a review does. */
async function decide(assetId: number, type: "approved" | "changes_requested", note?: string) {
  const { versions } = (await getAsset(assetId))!;
  await db().query("UPDATE assets SET status = $2 WHERE id = $1", [assetId, type]);
  await logEvent(db(), { actor: staff("priya"), type, assetId, versionId: versions[0].id, detail: { version: versions[0].number, note } });
}

describe("partner links", () => {
  it("opens only for a current, active link", async () => {
    expect(await getPartnerByToken(a.token)).toEqual(a);
    expect(await getPartnerByToken("nope")).toBeNull();
    expect(await getPartnerByToken("x".repeat(43))).toBeNull();
    await db().query("UPDATE partners SET active = false WHERE id = $1", [a.id]);
    expect(await getPartnerByToken(a.token)).toBeNull();
  });
  it("stops the old link when it is replaced, and never logs a link", async () => {
    await replaceLink(a.id, lead);
    expect(await getPartnerByToken(a.token)).toBeNull();
    const path = await partnerLink(a.id, lead);
    expect((await getPartnerByToken(path.slice(3)))!.id).toBe(a.id);
    const events = await rows<{ type: string; detail: unknown }>(db(), "SELECT type, detail FROM events ORDER BY id");
    expect(events.map((event) => event.type)).toEqual(["partner_added", "partner_added", "partner_link_replaced"]);
    expect(events[2].detail).toEqual({ partnerId: a.id, name: "Partner A" });
  });
  it("lets only a lead manage partners", async () => {
    for (const id of ["maya", "priya"] as const) {
      expect(await code(addPartner({ name: "New", contactEmail: "n@partner.example" }, staff(id)))).toBe("forbidden");
      expect(await code(partnerLink(a.id, staff(id)))).toBe("forbidden");
      expect(await code(replaceLink(a.id, staff(id)))).toBe("forbidden");
    }
    expect(await code(partnerLink(99, lead))).toBe("not_found");
    expect(await code(replaceLink(99, lead))).toBe("not_found");
  });
  it("refuses a repeated name and a bad email", async () => {
    expect(await code(addPartner({ name: " partner a ", contactEmail: "n@partner.example" }, lead))).toBe("invalid");
    await expect(addPartner({ name: "New", contactEmail: "nope" }, lead)).rejects.toThrow("valid email");
  });
});

describe("portal", () => {
  it("submits, reads feedback and revises through the link alone", async () => {
    fake.rules = [finding({ quote: "Our copy" })];
    const sent = await submitAction(a.token, form({ ...adForm, partnerId: String(b.id), channel: "email" }));
    expect(sent).toEqual({ ok: true, data: { ref: "CP-1001" } });
    expect((await getAsset(1))!.asset).toMatchObject({ partnerId: a.id, channel: "affiliate_page" });

    await db().query("UPDATE findings SET decision = 'accepted', decided_by = 'Priya Shah', decided_at = now()");
    await decide(1, "changes_requested", "Fix the fee line.");
    expect(await partnerFeedback(1, a.id)).toMatchObject({ note: "Fix the fee line.", items: [{ quote: "Our copy", fix: "f" }] });

    const { versions } = (await getAsset(1))!;
    const revision = { body: "Better copy", disclosures: "", changeNote: "Fixed the fee line" };
    expect(await reviseAction(a.token, "CP-1001", versions[0].id, form(revision))).toMatchObject({ ok: true });
    expect((await getAsset(1))!.versions).toMatchObject([{ number: 2, createdBy: "Partner A" }, { number: 1 }]);
  });
  it("checks a draft without saving, and reports missing fields", async () => {
    fake.rules = [finding({ quote: "Our copy" })];
    expect(await checkDraftAction(a.token, null, form(adForm))).toMatchObject({ ok: true, data: { findings: [{ quote: "Our copy" }] } });
    expect(await partnerAssets(a.id)).toEqual([]);
    expect(await submitAction(a.token, form({ ...adForm, body: " " }))).toMatchObject({ ok: false, fields: { body: "Add the ad copy." } });
  });
  it("refuses every action on a replaced link", async () => {
    await replaceLink(a.id, lead);
    const refused = { ok: false, error: expect.stringContaining("link") };
    expect(await submitAction(a.token, form(adForm))).toMatchObject(refused);
    expect(await checkDraftAction(a.token, null, form(adForm))).toMatchObject(refused);
    expect(await withdrawAction(a.token, "CP-1001")).toMatchObject(refused);
  });
});

describe("one partner cannot reach another's ad", () => {
  it("hides the ad, feedback and image, and refuses changes, exactly as if the ad did not exist", async () => {
    const { versionId } = await submitAsset({ ...sampleAd, image: { data: png, type: "image/png" } }, partnerActor(a));
    await decide(1, "changes_requested", "Private note");

    expect(await partnerAssets(b.id)).toEqual([]);
    expect(await code(partnerFeedback(1, b.id))).toBe("not_found");
    const change = form({ body: "Taken over", disclosures: "", changeNote: "Not mine", keepImage: "on" });
    const others = [await reviseAction(b.token, "CP-1001", versionId, change), await withdrawAction(b.token, "CP-1001"), await checkDraftAction(b.token, "CP-1001", change)];
    const unknown = [await reviseAction(b.token, "CP-1999", versionId, change), await withdrawAction(b.token, "CP-1999"), await checkDraftAction(b.token, "CP-1999", change)];
    expect(others.every((result) => !result.ok)).toBe(true);
    expect(others).toEqual(unknown);
    expect((await getAsset(1))!).toMatchObject({ asset: { status: "changes_requested" }, versions: [{ number: 1 }] });

    const image = (token: string) => getImageRoute(new Request(`http://test/api/images/${versionId}?t=${token}`), { params: Promise.resolve({ versionId: String(versionId) }) });
    expect((await image(b.token)).status).toBe(404);
    expect((await image("wrong")).status).toBe(404);
    expect((await image(a.token)).status).toBe(200);
  });
});

describe("feedback", () => {
  it("leaves out dismissed and open findings, and decisions in an unfinished review", async () => {
    fake.rules = [finding({ quote: "yes" }), finding({ quote: "no" }), finding({ quote: "undecided" })];
    const { versionId } = await submitAsset(sampleAd, partnerActor(a));
    expect(await partnerFeedback(1, a.id)).toEqual({ note: null, items: [] });
    await db().query("UPDATE findings SET decision = 'accepted', decided_by = 'Priya Shah', decided_at = now() WHERE quote = 'yes'");
    await db().query("UPDATE findings SET decision = 'dismissed', decision_reason = 'Secret reason', decided_by = 'Priya Shah', decided_at = now() WHERE quote = 'no'");
    expect((await partnerFeedback(1, a.id)).items).toEqual([]);
    await decide(1, "changes_requested", "Note 1");
    const feedback = await partnerFeedback(1, a.id);
    expect(feedback.items.map((item) => item.quote)).toEqual(["yes"]);
    expect(JSON.stringify(feedback)).not.toMatch(/Priya|Secret/);

    await submitRevision(1, versionId, { body: "New", disclosures: "", changeNote: "Changed", keepImage: false }, partnerActor(a));
    await db().query("UPDATE findings SET decision = 'accepted', decided_by = 'Priya Shah', decided_at = now() WHERE quote = 'undecided'  AND version_id <> $1", [versionId]);
    expect((await partnerFeedback(1, a.id)).items.map((item) => item.quote)).toEqual(["yes"]);
  });
});

describe("partner list", () => {
  it("counts ads by status and the share approved first time", async () => {
    for (let i = 0; i < 4; i++) await submitAsset(sampleAd, partnerActor(a));
    await decide(1, "approved");
    const { versions } = (await getAsset(2))!;
    await decide(2, "changes_requested", "x");
    await submitRevision(2, versions[0].id, { body: "New", disclosures: "", changeNote: "Changed", keepImage: false }, partnerActor(a));
    await decide(2, "approved");
    await decide(3, "changes_requested", "x");
    const [first, second] = await listPartners();
    expect(first).toMatchObject({ name: "Partner A", total: 4, waiting: 1, changesRequested: 1, approved: 2 });
    expect(first.firstPassRate).toBeCloseTo(1 / 3);
    expect(first).not.toHaveProperty("token");
    expect(second).toMatchObject({ total: 0, waiting: 0, firstPassRate: null });
    expect((await partnerAssets(a.id)).map((asset) => asset.id)).toEqual([3, 4, 2, 1]);
  });
});

describe("what a partner sees at once", () => {
  it("shows the old and current rate until the ad is sent again, to that partner only", async () => {
    await submitAsset(sampleAd, partnerActor(a));
    await decide(1, "approved");
    await db().query("INSERT INTO rates (id, product, label, percents, display, updated_by) VALUES ('test_rate', 'personal_loan', 'Test rate', '{9}', '9% APR', 'Ruth')");
    expect(await rateNotices(1, a.id)).toEqual([]);
    await db().query("UPDATE assets SET status = 'needs_rereview' WHERE id = 1");
    await logEvent(db(), { actor: lead, type: "rereview_opened", assetId: 1, detail: { rateId: "test_rate", from: "8% APR", to: "8.5% APR" } });
    expect(await rateNotices(1, a.id)).toEqual([{ label: "Test rate", from: "8% APR", to: "9% APR" }]);
    expect(await rateNotices(1, b.id)).toEqual([]);
    const { versions } = (await getAsset(1))!;
    await submitRevision(1, versions[0].id, { body: "Now 9% APR", disclosures: "", changeNote: "New rate", keepImage: false }, partnerActor(a));
    expect(await rateNotices(1, a.id)).toEqual([]);
  });
  it("keeps an optional note for the reviewer on version 1", async () => {
    expect(await submitAction(a.token, form({ ...adForm, note: " Survey attached to our contract. " }))).toMatchObject({ ok: true });
    expect(await submitAction(a.token, form(adForm))).toMatchObject({ ok: true });
    expect((await getAsset(1))!.versions[0].changeNote).toBe("Survey attached to our contract.");
    expect((await getAsset(2))!.versions[0].changeNote).toBe("");
  });
});
