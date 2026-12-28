import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { NewFinding } from "../core/types";

const fake = vi.hoisted(() => ({ rules: [] as NewFinding[] }));
vi.mock("../checks/rules", () => ({ runRules: () => fake.rules, matchRates: () => [] }));
vi.mock("../checks/ai", () => ({ runAiCheck: async () => ({ status: "complete", findings: [], cached: false }) }));

import { describeEvent, listEvents } from "../audit";
import { editInReview, getAsset, submitAsset, submitRevision } from "../core/assets";
import { finishChecks } from "../core/checks";
import { closeDb, db, rows } from "../core/db";
import { AppError } from "../core/errors";
import { resetDatabase, sampleAd, staff, testPartner } from "../core/testing";
import { approvalState, approve, comparedWith, decideFinding, highlight, lastDecision, requestChanges } from "./index";

const finding = (over: Partial<NewFinding> = {}): NewFinding => ({ ruleId: "fee-claim", origin: "rule", severity: "high", location: "body", quote: "No hidden fees", explanation: "e", suggestedFix: "f", ...over });
const code = (work: Promise<unknown>) => work.then(() => "ok", (error) => (error instanceof AppError ? error.code : String(error)));
const priya = staff("priya");
const events = () => rows<{ type: string; detail: Record<string, unknown> }>(db(), "SELECT type, detail FROM events WHERE type NOT IN ('submitted', 'revised', 'check_completed') ORDER BY id");

/** Submits an ad with the given findings and finishes its check. */
async function submitted(rules: NewFinding[] = [], finish = true) {
  fake.rules = rules;
  const { versionId } = await submitAsset(sampleAd, staff("maya"));
  if (finish) await finishChecks(versionId);
  return { versionId, ids: (await getAsset(1))!.findings.map((item) => item.id) };
}

beforeEach(resetDatabase);
afterAll(closeDb);

describe("approvalState", () => {
  const item = (severity: "high" | "medium" | "low", decision: "open" | "accepted" | "dismissed") => ({ severity, decision });
  it("allows approval when nothing blocks", () => {
    for (const status of ["in_review", "needs_rereview"] as const) {
      expect(approvalState(status, "complete", [item("low", "open"), item("high", "dismissed")])).toEqual({ canApprove: true, blockers: [], needsAiAcknowledgement: false });
    }
  });
  it("names every blocker", () => {
    for (const status of ["approved", "changes_requested", "withdrawn"] as const) expect(approvalState(status, "complete", []).blockers).toEqual(["This ad isn't waiting for review."]);
    expect(approvalState("in_review", "pending", []).blockers).toEqual(["The AI check is still running."]);
    expect(approvalState("in_review", "complete", [item("medium", "open")]).blockers).toEqual(["1 finding still needs a decision."]);
    expect(approvalState("in_review", "complete", [item("medium", "open"), item("high", "open")]).blockers).toEqual(["2 findings still need a decision."]);
    expect(approvalState("in_review", "complete", [item("low", "accepted")]).blockers).toEqual(["1 accepted finding must be fixed first."]);
    expect(approvalState("approved", "pending", [item("high", "open"), item("low", "accepted")]).blockers).toHaveLength(4);
  });
  it("asks for confirmation when the AI did not run", () => {
    expect(approvalState("in_review", "rules_only", [])).toEqual({ canApprove: true, blockers: [], needsAiAcknowledgement: true });
  });
});

describe("deciding findings", () => {
  it("records, changes and undoes a decision", async () => {
    const { ids: [id] } = await submitted([finding()]);
    await decideFinding(id, { decision: "accepted" }, priya);
    await decideFinding(id, { decision: "accepted" }, priya);
    await decideFinding(id, { decision: "dismissed", reason: "  Evidence on file " }, priya);
    expect((await getAsset(1))!.findings[0]).toMatchObject({ decision: "dismissed", decisionReason: "Evidence on file", decidedBy: "Priya Shah" });
    await decideFinding(id, { decision: "open" }, priya);
    expect((await getAsset(1))!.findings[0]).toMatchObject({ decision: "open", decisionReason: null, decidedBy: null, decidedAt: null });
    const log = await events();
    expect(log.map((event) => event.type)).toEqual(["finding_accepted", "finding_dismissed", "finding_reopened"]);
    expect(log[1].detail).toEqual({ findingId: id, ruleId: "fee-claim", severity: "high", quote: "No hidden fees", reason: "Evidence on file" });
  });
  it("refuses short reasons, other roles, unknown findings and closed ads", async () => {
    const { ids: [id] } = await submitted([finding()]);
    expect(await code(decideFinding(id, { decision: "dismissed", reason: " ok  " }, priya))).toBe("invalid");
    expect(await code(decideFinding(id, { decision: "accepted" }, staff("maya")))).toBe("forbidden");
    expect(await code(decideFinding(id, { decision: "accepted" }, await testPartner("Partner A")))).toBe("forbidden");
    expect(await code(decideFinding(999, { decision: "accepted" }, priya))).toBe("not_found");
    await db().query("UPDATE assets SET status = 'withdrawn'");
    expect(await code(decideFinding(id, { decision: "accepted" }, priya))).toBe("wrong_status");
  });
});

describe("approving", () => {
  it("approves a clear ad and records it", async () => {
    const { versionId } = await submitted([finding({ severity: "low" })]);
    await approve(versionId, { note: " Good ", acknowledgeNoAi: false }, priya);
    expect((await getAsset(1))!.asset).toMatchObject({ status: "approved", approvedAt: expect.any(Date) });
    expect(await events()).toEqual([{ type: "approved", detail: { version: 1, note: "Good", withoutAi: false } }]);
    expect(await lastDecision(1)).toMatchObject({ type: "approved", versionId, versionNumber: 1, note: "Good", by: "Priya Shah" });
    expect(await code(approve(versionId, { acknowledgeNoAi: false }, priya))).toBe("wrong_status");
  });
  it("lets a lead approve their own ad, and says so on record", async () => {
    fake.rules = [];
    const { versionId } = await submitAsset(sampleAd, staff("ruth"));
    await finishChecks(versionId);
    await approve(versionId, { acknowledgeNoAi: false }, staff("ruth"));
    expect((await events())[0].detail).toEqual({ version: 1, withoutAi: false, ownAd: true });
    expect(await lastDecision(1)).toMatchObject({ by: "Ruth Adler", ownAd: true });
    const { events: [latest] } = await listEvents({ type: "approved" });
    expect(describeEvent(latest)).toBe("Approved version 1 of an ad they sent themselves");
  });
  it("enforces every blocker on the server", async () => {
    const { versionId, ids: [id] } = await submitted([finding()], false);
    const attempt = () => code(approve(versionId, { acknowledgeNoAi: true }, priya));
    expect(await attempt()).toBe("blocked"); // running, and open
    await finishChecks(versionId);
    expect(await attempt()).toBe("blocked"); // open
    await decideFinding(id, { decision: "accepted" }, priya);
    expect(await attempt()).toBe("blocked"); // accepted
    await decideFinding(id, { decision: "dismissed", reason: "Evidence on file" }, priya);
    expect(await code(approve(versionId, { acknowledgeNoAi: true }, staff("maya")))).toBe("forbidden");
    expect(await attempt()).toBe("ok");
  });
  it("needs confirmation without the AI, and closes a check that died", async () => {
    const { versionId } = await submitted([], false);
    await db().query("UPDATE versions SET check_started_at = now() - interval '3 minutes'");
    expect(await code(approve(versionId, { acknowledgeNoAi: false }, priya))).toBe("blocked");
    await approve(versionId, { acknowledgeNoAi: true }, priya);
    expect((await events())[0].detail).toEqual({ version: 1, withoutAi: true });
    expect((await getAsset(1))!.versions[0].checkStatus).toBe("rules_only");
  });
  it("lets only one of two reviewers decide", async () => {
    const { versionId } = await submitted();
    const results = await Promise.all([code(approve(versionId, { acknowledgeNoAi: false }, priya)), code(requestChanges(versionId, "Please reword", staff("daniel")))]);
    expect(results.sort()).toEqual(["ok", "wrong_status"]);
    expect(await events()).toHaveLength(1);
  });
});

describe("editing during review", () => {
  const edit = { body: "New copy", disclosures: "", changeNote: "" };
  it("saves a checked version that the same reviewer can approve, on record", async () => {
    const { versionId } = await submitted([finding()]);
    const { queuedAt } = (await getAsset(1))!.asset;
    fake.rules = [];
    const { versionId: edited } = await editInReview(1, versionId, edit, priya);
    expect(await code(approve(edited, { acknowledgeNoAi: false }, priya))).toBe("blocked"); // checked again first
    await finishChecks(edited);
    await approve(edited, { acknowledgeNoAi: false }, priya);
    const { asset, versions } = (await getAsset(1))!;
    expect(asset).toMatchObject({ status: "approved", queuedAt });
    expect(versions).toMatchObject([{ number: 2, body: "New copy", createdBy: "Priya Shah", byReviewer: true }, { number: 1, body: sampleAd.body, byReviewer: false }]);
    expect(await events()).toEqual([{ type: "edited", detail: { version: 2 } }, { type: "approved", detail: { version: 2, withoutAi: false, ownEdits: true } }]);
    expect((await listEvents({})).events.map(describeEvent)).toEqual(expect.arrayContaining(["Approved version 2 with their own edits", "Edited the ad during review and saved it as version 2"]));
    expect(await lastDecision(1)).toMatchObject({ ownAd: false, ownEdits: true });
  });
  it("keeps an ad in re-review, and lets another reviewer approve without the mark", async () => {
    const { versionId } = await submitted();
    await db().query("UPDATE assets SET status = 'needs_rereview'");
    const { versionId: edited } = await editInReview(1, versionId, edit, staff("daniel"));
    expect((await getAsset(1))!.asset.status).toBe("needs_rereview");
    await finishChecks(edited);
    await approve(edited, { acknowledgeNoAi: false }, priya);
    expect((await events()).at(-1)!.detail).toEqual({ version: 2, withoutAi: false });
  });
  it("refuses other roles, old versions, unchanged text and ads not in review", async () => {
    const { versionId } = await submitted();
    expect(await code(editInReview(1, versionId, edit, staff("maya")))).toBe("forbidden");
    expect(await code(editInReview(1, versionId, edit, await testPartner("Partner A")))).toBe("forbidden");
    expect(await code(editInReview(1, versionId + 1, edit, priya))).toBe("stale");
    expect(await code(editInReview(1, versionId, { ...edit, body: sampleAd.body, disclosures: sampleAd.disclosures }, priya))).toBe("invalid");
    await requestChanges(versionId, "Please reword", priya);
    expect(await code(editInReview(1, versionId, edit, priya))).toBe("wrong_status");
  });
  it("compares with the submitter's own version", () => {
    const [sent, resent, editedOnce, editedTwice] = [false, false, true, true].map((byReviewer, index) => ({ byReviewer, number: index + 1 }));
    expect(comparedWith([sent])).toBeUndefined();
    expect(comparedWith([resent, sent])).toBe(sent);
    expect(comparedWith([editedTwice, editedOnce, resent, sent])).toBe(resent);
  });
});

describe("requesting changes", () => {
  it("needs an accepted finding or a note", async () => {
    const { versionId, ids: [id] } = await submitted([finding()]);
    expect(await code(requestChanges(versionId, " no ", priya))).toBe("invalid");
    await decideFinding(id, { decision: "accepted" }, priya);
    await requestChanges(versionId, "", priya);
    expect((await getAsset(1))!.asset.status).toBe("changes_requested");
    expect((await events()).at(-1)).toEqual({ type: "changes_requested", detail: { version: 1, note: "", findingIds: [id] } });
  });
  it("refuses decisions on a version that has been replaced", async () => {
    const { versionId, ids: [id] } = await submitted([finding()]);
    await requestChanges(versionId, "Please reword", priya);
    await submitRevision(1, versionId, { body: "New copy", disclosures: "", changeNote: "Reworded", keepImage: true }, staff("maya"));
    expect(await code(approve(versionId, { acknowledgeNoAi: true }, priya))).toBe("stale");
    expect(await code(requestChanges(versionId, "Please reword", priya))).toBe("stale");
    expect(await code(decideFinding(id, { decision: "accepted" }, priya))).toBe("stale");
  });
});

describe("highlight", () => {
  const show = (text: string, ...quotes: string[]) => {
    const parts = highlight(text, quotes.map((quote, index) => ({ id: index + 1, quote })));
    expect(parts.map((part) => part.text).join("")).toBe(text);
    return parts.map((part) => (part.findingIds.length ? `${part.text}<${part.findingIds}>` : part.text));
  };
  it("handles none, missing and empty quotes", () => {
    expect(show("Plain copy")).toEqual(["Plain copy"]);
    expect(show("Plain copy", "", "not here")).toEqual(["Plain copy"]);
    expect(show("", "x")).toEqual([]);
  });
  it("marks every occurrence", () => { expect(show("Act now. Act now!", "Act now")).toEqual(["Act now<1>", ". ", "Act now<1>", "!"]); });
  it("splits overlapping, nested and identical quotes", () => {
    expect(show("low fixed rate today", "low fixed", "fixed rate")).toEqual(["low <1>", "fixed<1,2>", " rate<2>", " today"]);
    expect(show("no hidden fees", "no hidden fees", "hidden", "no hidden fees")).toEqual(["no <1,3>", "hidden<1,2,3>", " fees<1,3>"]);
  });
  it("does not match inside another number or word", () => {
    expect(show("10% APR, 2.0% APR, 0% APR", "0% APR")).toEqual(["10% APR, 2.0% APR, ", "0% APR<1>"]);
    expect(show("unfixed", "fixed")).toEqual(["un", "fixed<1>"]); // better than showing nothing
  });
  it("accepts special characters, line breaks and curly quotes", () => {
    expect(show("Save $5 (max)* today", "$5 (max)*")).toEqual(["Save ", "$5 (max)*<1>", " today"]);
    expect(show("Get pre-approved now", "pre-approved")).toEqual(["Get ", "pre-approved<1>", " now"]);
    expect(show("won\u2019t\naffect it", "won't affect")).toEqual(["won\u2019t\naffect<1>", " it"]);
  });
});
