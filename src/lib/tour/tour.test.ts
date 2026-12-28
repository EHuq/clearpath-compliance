import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { seed } from "../../../scripts/seed";
import { runRules } from "../checks/rules";
import { getAsset, parseRef, submitAsset } from "../core/assets";
import { closeDb, db, rows } from "../core/db";
import { resetDatabase, sampleAd, staff } from "../core/testing";
import { getRates } from "../rates";
import { requestChanges } from "../review";
import { FLOW_IDS, moveTo, parseTour, placeOf, progress, startFlow, tourView, waitingFor, type FlowId } from "./index";

beforeEach(async () => { await resetDatabase(); await seed(); });
afterAll(closeDb);

/** Presses Next to the end without doing anything by hand. */
async function walk(flow: FlowId) {
  let active = await startFlow(flow);
  const places = [await placeOf(active)];
  for (let step = 1; (await tourView({ active, done: [] })).active!.steps.length > step; step++) {
    active = await moveTo(active, step);
    places.push(await placeOf(active));
  }
  return { active, places };
}
const adOf = async (ref: string) => (await getAsset(parseRef(ref)!))!;

describe("every flow", () => {
  it.each(FLOW_IDS)("%s can be skipped through, three times in a row", async (flow) => {
    for (let run = 0; run < 3; run++) {
      const { places } = await walk(flow);
      for (const { href } of places) expect(href).toMatch(/^\/(?!\/)/);
      expect(places.join()).not.toContain("undefined");
    }
  });
});

describe("skipped steps", () => {
  it("sends the review ad back and revises it, with real events", async () => {
    const { active } = await walk("review");
    const { asset, versions } = await adOf(active.vars.ref!);
    expect(asset.status).toBe("in_review");
    expect(versions).toHaveLength(2);
    const events = await rows<{ type: string }>(db(), "SELECT type FROM events WHERE asset_id = $1 ORDER BY id", [asset.id]);
    expect(events.map(({ type }) => type)).toEqual(expect.arrayContaining(["finding_accepted", "changes_requested", "revised"]));
  });
  it("waits until the visitor has done the step", async () => {
    const start = await startFlow("review");
    expect(await waitingFor(start)).toMatch(/still need a decision/);
    expect(await waitingFor({ ...start, step: 1 })).toMatch(/sent back/);
    expect(await waitingFor({ ...await moveTo(start, 2), step: 1 })).toBeNull();
    const queue = await startFlow("queue");
    expect(await waitingFor(queue)).toMatch(/submitted/);
    await submitAsset({ ...sampleAd, title: "My own title" }, staff("maya"));
    expect(await waitingFor(queue)).toBeNull();
    const found = await moveTo(queue, 1);
    expect((await adOf(found.vars.ref!)).asset.title).toBe("My own title");
  });
  it("shows the earlier reason on version 2", async () => {
    const { active } = await walk("review");
    const { findings, versions } = await adOf(active.vars.ref!);
    expect(findings.find(({ versionId }) => versionId === versions[0].id)?.prior?.reason).toMatch(/campaign/);
  });
  it("moves on from work done in another order", async () => {
    // Submitting the faulty draft leads to the fix, and the fixed ad must then be a new one.
    const check = await startFlow("check");
    expect(await progress(check)).toBeNull();
    await submitAsset({ ...sampleAd, title: "Faulty draft" }, staff("maya"));
    expect(await progress(check)).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const fix = await moveTo(check, 1);
    expect((await tourView({ active: fix, done: [] })).active!.tasks[0].text).toMatch(/already submitted/);
    expect(await progress(fix)).toBeNull();
    await submitAsset({ ...sampleAd, title: "Fixed ad" }, staff("maya"));
    expect(await progress(fix)).toBe(3);
    expect((await adOf((await moveTo(fix, 3)).vars.ref!)).asset.title).toBe("Fixed ad");

    const review = await startFlow("review");
    const { versions } = await adOf(review.vars.ref!);
    await requestChanges(versions[0].id, "Please fix the offer.", staff("priya"));
    expect(await progress(review)).toBe(2);
    expect(await progress({ ...review, step: 2 })).toBeNull();
  });
  it("keeps work done by hand", async () => {
    const first = await moveTo(await startFlow("review"), 4);
    const again = await moveTo(await moveTo(first, 0), 4);
    expect((await adOf(again.vars.ref!)).versions).toHaveLength(2);
  });
  it("reopens live ads by changing the rate once", async () => {
    const { active } = await walk("rates");
    expect((await adOf(active.vars.ref!)).asset.status).toBe("needs_rereview");
    for (const last of [active, (await walk("rates")).active]) {
      const { asset } = await adOf(last.vars.ref!);
      const [body, disclosures = ""] = (await tourView({ active: last, done: [] })).active!.tasks.flatMap(({ copy }) => copy ?? []);
      expect(body).toBeTruthy();
      expect(runRules({ ...asset, body, disclosures, rates: await getRates(asset.product) })).toEqual([]);
    }
    // It was approved before this walkthrough, which must not count as finishing the last step.
    const fresh = await startFlow("rates");
    expect(await progress(fresh)).toBeNull();
    const changes = () => rows(db(), "SELECT id FROM events WHERE type = 'rate_changed'");
    const before = (await changes()).length;
    await moveTo(await moveTo(active, 0), 3);
    expect(await changes()).toHaveLength(before);
  });
  it("sends the partner's fix as the partner", async () => {
    const { active } = await walk("partners");
    const { asset, versions } = await adOf(active.vars.ref!);
    expect(versions[0].createdBy).toBe(asset.partnerName);
  });
});

it("corrected samples pass the fixed rules, before and after a rate change", async () => {
  for (let run = 0; run < 2; run++) {
    const samples: [FlowId, number, "personal_loan" | "credit_card", "social" | "affiliate_page"][] = [["check", 1, "credit_card", "social"], ["review", 3, "credit_card", "social"], ["partners", 2, "personal_loan", "affiliate_page"]];
    for (const [flow, step, product, channel] of samples) {
      const [body, disclosures] = (await tourView({ active: await moveTo(await startFlow(flow), step), done: [] })).active!.tasks.flatMap(({ copy }) => copy ?? []);
      const findings = runRules({ product, channel, source: flow === "partners" ? "affiliate" : "internal", body, disclosures, rates: await getRates(product) });
      // The review sample keeps one low finding, to show the earlier reason again.
      expect(findings.map(({ ruleId }) => ruleId)).toEqual(flow === "review" ? ["urgency"] : []);
    }
    await walk("rates");
    await walk("rates");
  }
});

it("falls back to the list when the cookie or the sample data is unusable", async () => {
  expect(parseTour("not json").active).toBeNull();
  expect(parseTour('{"active":{"flow":"nope"},"done":[]}').active).toBeNull();
  const { active } = await walk("partners");
  await resetDatabase();
  expect((await tourView({ active, done: ["check"] })).active).toBeNull();
});
