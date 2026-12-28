/** The rates library and re-review. Owned by E1. */
import { z } from "zod";
import { runRules } from "../checks/rules";
import { assertCan } from "../core/actors";
import { ASSET_SELECT } from "../core/assets";
import { getRule } from "../core/catalogue";
import { saveFindings } from "../core/checks";
import { db, rows, transaction, type Db } from "../core/db";
import { AppError } from "../core/errors";
import { logEvent } from "../core/events";
import type { Actor, Asset, NewFinding, Rate } from "../core/types";

const RATE_COLUMNS = "id, product, label, percents, display, updated_by, updated_at";
const RATE_RULE = "rate-not-in-library";

/** Rates for one product, or all. Pass the transaction when inside one. */
export async function getRates(product?: Rate["product"], on: Db = db()): Promise<Rate[]> {
  return rows<Rate>(on, `SELECT ${RATE_COLUMNS} FROM rates WHERE $1::text IS NULL OR product = $1 ORDER BY product, id`, [product ?? null]);
}

/** One rate, or null when there is none with this id. */
export async function getRate(rateId: string): Promise<Rate | null> {
  return (await getRates()).find((rate) => rate.id === rateId) ?? null;
}

export interface RateImpact {
  live: Asset[];
  inReview: Asset[];
  /** Live ads already waiting for re-review. A further change refreshes their suggested fix. */
  alreadyReopened: Asset[];
  /** Partners behind the live ads, including those already waiting for re-review. */
  partners: { name: string; count: number }[];
}

/** An ad with the text of its latest version. */
interface QuotingAd extends Asset { versionId: number; body: string; disclosures: string; linked: boolean }

const rateFindings = (ad: QuotingAd, rates: Rate[]) => runRules({ ...ad, rates }).filter((finding) => finding.ruleId === RATE_RULE);
const without = (findings: NewFinding[], known: NewFinding[]) =>
  findings.filter((finding) => !known.some((other) => other.location === finding.location && other.quote === finding.quote));

/**
 * Ads that quote a rate. asset_rates only links ads that state every percentage of a rate, so an ad saying
 * "from 8.99% APR" has no link. It still counts: without this rate in the library, its percentage would be flagged.
 */
async function adsQuoting(on: Db, rate: Rate, rates: Rate[]): Promise<QuotingAd[]> {
  const ads = await rows<QuotingAd>(on,
    `SELECT ad.*, v.id AS version_id, v.body, v.disclosures,
            EXISTS (SELECT 1 FROM asset_rates link WHERE link.asset_id = ad.id AND link.rate_id = $2) AS linked
     FROM (${ASSET_SELECT} WHERE a.product = $1 AND a.status <> 'withdrawn') ad
     JOIN LATERAL (SELECT id, body, disclosures FROM versions WHERE asset_id = ad.id ORDER BY number DESC LIMIT 1) v ON true
     ORDER BY ad.launch_date, ad.id`, [rate.product, rate.id]);
  const others = rates.filter((other) => other.id !== rate.id);
  return ads.filter((ad) => ad.linked || without(rateFindings(ad, others), rateFindings(ad, rates)).length > 0);
}

/** Ads that quote this rate, shown before the change is confirmed. live: approved. inReview: in_review and changes_requested. */
export async function rateImpact(rateId: string): Promise<RateImpact> {
  const rate = await getRate(rateId);
  if (!rate) throw new AppError("not_found", "We couldn't find that rate.");
  const ads = await adsQuoting(db(), rate, await getRates(rate.product));
  const live = ads.filter((ad) => ad.status === "approved");
  const alreadyReopened = ads.filter((ad) => ad.status === "needs_rereview");
  const counts = new Map<string, number>();
  for (const { partnerName } of [...live, ...alreadyReopened]) if (partnerName) counts.set(partnerName, (counts.get(partnerName) ?? 0) + 1);
  return {
    live, alreadyReopened,
    inReview: ads.filter((ad) => ad.status === "in_review" || ad.status === "changes_requested"),
    partners: [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
  };
}

const changeSchema = z.object({
  percents: z.array(z.number("Use numbers, such as 8.99, 29.99.").min(0, "A rate can't be negative.").max(100, "A rate can't be over 100%.")
    .refine((value) => Math.abs(value * 1000 - Math.round(value * 1000)) < 1e-6, "Use at most 3 decimal places."))
    .min(1, "Add at least one percentage.").max(6, "Add at most 6 percentages.")
    .transform((values) => [...new Set(values)].sort((a, b) => a - b)),
  display: z.string().trim().min(3, "Add the approved wording.").max(200, "Keep the wording under 200 characters."),
}).superRefine(({ percents, display }, context) => {
  // The wording becomes the suggested fix, so it must state the same numbers.
  const stated = (display.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  const missing = percents.filter((value) => !stated.includes(value));
  if (missing.length > 0) context.addIssue({ code: "custom", path: ["display"], message: `The wording must include ${missing.map((value) => `${value}%`).join(" and ")}.` });
});

/**
 * Changes a rate and reopens the ads it affects. Lead only. One transaction:
 * 1. Lock the rate. Reject a change to the same values.
 * 2. Update it and log rate_changed.
 * 3. For each approved ad that quotes it: set needs_rereview and queued_at, and log rereview_opened.
 * 4. For the latest version of those, of in_review ads and of ads already in re-review: run runRules again and save
 *    new findings. The outdated rate then shows as rate-not-in-library, with the new rate as the fix. No AI calls.
 *    If no percentage is outdated (only the wording changed, say), one finding asks the reviewer to compare the ad.
 */
export async function changeRate(rateId: string, change: { percents: number[]; display: string }, actor: Actor): Promise<{ reopened: number }> {
  assertCan(actor, "rate.edit");
  const { percents, display } = changeSchema.parse(change);
  return transaction(async (tx) => {
    const [old] = await rows<Rate>(tx, `SELECT ${RATE_COLUMNS} FROM rates WHERE id = $1 FOR UPDATE`, [rateId]);
    if (!old) throw new AppError("not_found", "We couldn't find that rate.");
    if (old.display === display && String([...old.percents].sort((a, b) => a - b)) === String(percents)) {
      throw new AppError("invalid", "Nothing has changed. Enter a new rate.");
    }
    // Wait for reviews in progress, so an ad approved a moment ago is seen as approved.
    await tx.query("SELECT id FROM assets WHERE product = $1 AND status <> 'withdrawn' ORDER BY id FOR UPDATE", [old.product]);
    const oldRates = await getRates(old.product, tx);
    const ads = await adsQuoting(tx, old, oldRates);
    const live = ads.filter((ad) => ad.status === "approved");

    await tx.query("UPDATE rates SET percents = $2, display = $3, updated_by = $4, updated_at = now() WHERE id = $1", [rateId, percents, display, actor.name]);
    const detail = { rateId, from: old.display, to: display };
    await logEvent(tx, { actor, type: "rate_changed", detail: { ...detail, affected: live.length } });
    const newRates = await getRates(old.product, tx);

    for (const ad of ads.filter((quoting) => quoting.status !== "changes_requested")) {
      if (ad.status === "approved") {
        await tx.query("UPDATE assets SET status = 'needs_rereview', queued_at = now(), updated_at = now() WHERE id = $1", [ad.id]);
        await logEvent(tx, { actor, assetId: ad.id, versionId: ad.versionId, type: "rereview_opened", detail });
      }
      await recheck(tx, ad, { old, oldRates, newRates, display }, actor);
    }
    return { reopened: live.length };
  });
}

/** Step 4 for one ad. */
async function recheck(tx: Db, ad: QuotingAd, change: { old: Rate; oldRates: Rate[]; newRates: Rate[]; display: string }, actor: Actor): Promise<void> {
  const changed: NewFinding = {
    ruleId: RATE_RULE, origin: "rule", severity: getRule(RATE_RULE).severity, location: "whole", quote: "",
    explanation: `${change.old.label} changed from "${change.old.display}" to "${change.display}" after this ad was written.`,
    suggestedFix: `Use the current rate: ${change.display}.`,
  };
  const outdated = rateFindings(ad, change.newRates);
  const caused = without(outdated, rateFindings(ad, change.oldRates));
  const covered = caused.length > 0 || (ad.status === "needs_rereview" && outdated.length > 0);
  if (!covered) caused.push(changed);
  await saveFindings(tx, ad.versionId, [...runRules({ ...ad, rates: change.newRates }), ...(covered ? [] : [changed])]);

  // A finding saved by an earlier change keeps its row, so give it the newest rate.
  for (const finding of [...outdated, changed]) {
    await tx.query(
      `UPDATE findings SET explanation = $4, suggested_fix = $5
       WHERE version_id = $1 AND rule_id = '${RATE_RULE}' AND location = $2 AND quote = $3 AND decision <> 'dismissed'`,
      [ad.versionId, finding.location, finding.quote, finding.explanation, finding.suggestedFix]);
  }
  // A dismissal made under the old rate says nothing about the new one.
  for (const finding of caused) {
    const [reopened] = await rows<{ id: number }>(tx,
      `UPDATE findings SET decision = 'open', decision_reason = NULL, decided_by = NULL, decided_at = NULL, explanation = $4, suggested_fix = $5
       WHERE version_id = $1 AND rule_id = '${RATE_RULE}' AND location = $2 AND quote = $3 AND decision = 'dismissed' RETURNING id`,
      [ad.versionId, finding.location, finding.quote, finding.explanation, finding.suggestedFix]);
    if (reopened) {
      await logEvent(tx, {
        actor, assetId: ad.id, versionId: ad.versionId, type: "finding_reopened",
        detail: { findingId: reopened.id, ruleId: RATE_RULE, severity: finding.severity, quote: finding.quote, reason: `${change.old.label} changed.` },
      });
    }
  }
}
