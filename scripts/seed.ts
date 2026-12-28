/**
 * Invented ads for the demo. Findings come from running the fixed rules, never from this file.
 * Rows are written directly, because the normal functions always use the current time.
 */
import { randomBytes } from "node:crypto";
import { STAFF, SYSTEM } from "../src/lib/core/actors";
import { linkRates, ASSET_SELECT } from "../src/lib/core/assets";
import { saveFindings } from "../src/lib/core/checks";
import { rows, transaction, type Db } from "../src/lib/core/db";
import { logEvent } from "../src/lib/core/events";
import { torontoDay } from "../src/lib/core/format";
import { runRules } from "../src/lib/checks/rules";
import { getRates } from "../src/lib/rates";
import type { Actor, Asset, AssetStatus, Channel, Product } from "../src/lib/core/types";

interface Step {
  body: string;
  disclosures?: string;
  changeNote?: string;
  /** Left out when the version is still waiting for a decision. */
  decision?: { afterHours: number; by: "priya" | "daniel" | "ruth"; approve: boolean; note?: string; accept?: string[]; dismiss?: Record<string, string> };
  /** Hours from the last decision to this version. */
  afterHours?: number;
}
interface SampleAd { title: string; product: Product; channel: Channel; partner?: string; startedDaysAgo: number; launchInDays: number; assignedTo?: string; withdrawn?: boolean; /** Approved under the old card rate, then reopened by OLD_CARD_APR's change. */ quotesOldCardApr?: boolean; steps: Step[] }

const PARTNERS = [
  ["Penny & Pine Reviews", "partners@pennypine.example"],
  ["CardCompass Daily", "ads@cardcompass.example"],
  ["HomeKey Guides", "hello@homekey.example"],
  ["BorrowBright Blog", "team@borrowbright.example"],
];

const RATES: [string, Product, string, number[], string][] = [
  ["loan_apr", "personal_loan", "Personal loan APR range", [8.99, 29.99], "8.99% to 29.99% APR"],
  ["card_apr", "credit_card", "Card ongoing variable APR", [19.99, 28.99], "19.99% to 28.99% variable APR"],
  ["card_intro", "credit_card", "Card intro offer", [0], "0% intro APR for 15 months"],
  ["mortgage_30yr", "mortgage_prequal", "30-year mortgage", [6.25, 6.41], "6.25% interest rate, 6.41% APR"],
];

/** The card APR before a rate change ten days ago. */
const OLD_CARD_APR = { percents: [18.99, 27.99], display: "18.99% to 27.99% variable APR", changedDaysAgo: 10 };

const PREQUAL = "Prequalification is not a commitment to lend. Subject to credit approval.";
const LOAN_TERMS = `${PREQUAL} Example: $10,000 at 8.99% APR is repaid in 36 monthly payments of $317.95. An origination fee may be deducted from the loan amount. Continuing to a full application may require a hard credit inquiry.`;
const CARD_TERMS = "Subject to credit approval. After the intro period, the ongoing APR is 19.99% to 28.99% variable. Annual fee: $0.";
const MORTGAGE_TERMS = `${PREQUAL} Example: a $300,000 loan with 20% down, 360 monthly payments of $1,847.15 for principal and interest, 6.41% APR. ClearPath Financial, NMLS #000000 (sample).`;
const PAID = "We earn a commission if you apply through links on this page.";

const ADS: SampleAd[] = [
  // Waiting for review
  { title: "Debt payoff landing page", product: "personal_loan", channel: "web", startedDaysAgo: 3, launchInDays: 1, assignedTo: "priya", steps: [
    { body: "No hidden fees. One simple payment.\nGet pre-approved for a personal loan with rates as low as 8.99%. Everyone's situation is different, so checking won't affect your credit score.", disclosures: "An origination fee is deducted from the loan amount." } ] },
  { title: "Travel card launch post", product: "credit_card", channel: "social", startedDaysAgo: 2, launchInDays: 3, steps: [
    { body: "Your next trip starts here. 0% APR on everything you book, plus 2% cash back every day. Act now!" } ] },
  { title: "Best first-time buyer loans", product: "mortgage_prequal", channel: "affiliate_page", partner: "HomeKey Guides", startedDaysAgo: 4, launchInDays: 6, steps: [
    { body: "ClearPath is our top pick for first-time buyers. This government approved program locks in a fixed rate, then moves to an adjustable rate after year five. Prequalify today.", disclosures: "This page contains an affiliate link." } ] },
  { title: "Prequalify reminder text", product: "personal_loan", channel: "sms", startedDaysAgo: 1, launchInDays: 9, assignedTo: "daniel", steps: [
    { body: "ClearPath: you started a loan check. See if you prequalify in minutes.", disclosures: PREQUAL } ] },
  { title: "Winter savings loan search ad", product: "personal_loan", channel: "search", startedDaysAgo: 0, launchInDays: 14, steps: [
    { body: "See if you prequalify for a ClearPath personal loan. Current rates: 8.99% to 29.99% APR.", disclosures: LOAN_TERMS } ] },
  { title: "Everyday card comparison", product: "credit_card", channel: "affiliate_page", partner: "CardCompass Daily", startedDaysAgo: 6, launchInDays: 2, assignedTo: "priya", steps: [
    { body: "The ClearPath Everyday Card is the best rate on the market. No annual fee and guaranteed approval for our readers.", decision: { afterHours: 20, by: "priya", approve: false, note: "Please remove the approval promise and add a clear paid disclosure.", accept: ["approval-claim", "affiliate-disclosure", "superlative"] } },
    { afterHours: 45, changeNote: "Removed the approval promise and added our commission disclosure.", body: `${PAID}\nThe ClearPath Everyday Card has no annual fee and one of the best rates we have seen.`, disclosures: "Subject to credit approval." } ] },
  // Waiting for the submitter
  { title: "Refinance and be debt free", product: "mortgage_prequal", channel: "email", startedDaysAgo: 5, launchInDays: 7, steps: [
    { body: "Wipe out your debt with a ClearPath mortgage. Prequalify in ten minutes.", disclosures: PREQUAL, decision: { afterHours: 26, by: "daniel", approve: false, note: "The debt does not go away, it moves. The email also needs an opt-out and our postal address.", accept: ["mortgage-debt-erased", "email-opt-out", "nmls-missing"] } } ] },
  { title: "Five ways to pay for a renovation", product: "personal_loan", channel: "affiliate_page", partner: "BorrowBright Blog", startedDaysAgo: 8, launchInDays: 4, steps: [
    { body: "A ClearPath loan can cover a new kitchen, with rates from 7.49% APR and instant approval.", disclosures: PAID, decision: { afterHours: 31, by: "priya", approve: false, note: "The rate is out of date, and we can't promise instant approval.", accept: ["rate-not-in-library", "approval-claim"] } } ] },
  // Approved and live
  { title: "Personal loan home page", product: "personal_loan", channel: "web", startedDaysAgo: 52, launchInDays: -44, steps: [
    { body: "Personal loans with no fees and guaranteed low rates.", decision: { afterHours: 70, by: "priya", approve: false, note: "We charge an origination fee, so this isn't accurate.", accept: ["fee-claim", "superlative"] } },
    { afterHours: 30, changeNote: "Removed the fee and rate promises. Added rates and terms.", body: "Personal loans that fit your plans. Rates from 8.99% to 29.99% APR. See if you prequalify.", disclosures: LOAN_TERMS, decision: { afterHours: 22, by: "priya", approve: true } } ] },
  { title: "Balance transfer display ad", product: "credit_card", channel: "display", startedDaysAgo: 40, launchInDays: -30, steps: [
    { body: "0% APR on balance transfers.", disclosures: CARD_TERMS, decision: { afterHours: 48, by: "daniel", approve: false, note: "The intro label, end date and later APR must sit beside the offer.", accept: ["card-intro-label", "card-intro-end"] } },
    { afterHours: 18, changeNote: "Moved the intro terms next to the offer.", body: "0% intro APR for 15 months on balance transfers, then 19.99% to 28.99% variable APR.", disclosures: CARD_TERMS, decision: { afterHours: 15, by: "daniel", approve: true } } ] },
  { title: "Card review: ClearPath Everyday", product: "credit_card", channel: "affiliate_page", partner: "Penny & Pine Reviews", startedDaysAgo: 33, launchInDays: -27, steps: [
    { body: `${PAID}\nThe ClearPath Everyday Card offers a 0% intro APR for 15 months, then 19.99% to 28.99% variable APR.`, disclosures: CARD_TERMS, decision: { afterHours: 41, by: "priya", approve: true, note: "Clear disclosure and complete terms." } } ] },
  { title: "Loan basics for freelancers", product: "personal_loan", channel: "affiliate_page", partner: "BorrowBright Blog", startedDaysAgo: 27, launchInDays: -20, steps: [
    { body: `${PAID}\nClearPath personal loans currently run from 8.99% to 29.99% APR. You can see if you prequalify online.`, disclosures: LOAN_TERMS, decision: { afterHours: 36, by: "daniel", approve: true } } ] },
  { title: "First home prequalification page", product: "mortgage_prequal", channel: "web", startedDaysAgo: 21, launchInDays: -12, steps: [
    { body: "Start your home search with a number in mind. Rates today: 6.25% interest rate, 6.41% APR.", disclosures: "Prequalification is not a commitment to lend.", decision: { afterHours: 52, by: "ruth", approve: false, note: "Add our NMLS line and a full payment example.", accept: ["nmls-missing"] } },
    { afterHours: 12, changeNote: "Added the NMLS line and payment example.", body: "Start your home search with a number in mind. Rates today: 6.25% interest rate, 6.41% APR. See if you prequalify.", disclosures: MORTGAGE_TERMS, decision: { afterHours: 19, by: "ruth", approve: true } } ] },
  { title: "Home buying checklist", product: "mortgage_prequal", channel: "affiliate_page", partner: "HomeKey Guides", startedDaysAgo: 15, launchInDays: -8, steps: [
    { body: `${PAID}\nStep 3: see if you prequalify with ClearPath before you tour homes.`, disclosures: MORTGAGE_TERMS, decision: { afterHours: 28, by: "priya", approve: true } } ] },
  { title: "Loan offer direct mail", product: "personal_loan", channel: "direct_mail", startedDaysAgo: 11, launchInDays: -2, steps: [
    { body: "Planning something big? Rates from 8.99% to 29.99% APR. Offer ends January 31, so act now.", disclosures: LOAN_TERMS, decision: { afterHours: 17, by: "daniel", approve: true, note: "The end date is real, so the low finding is fine.", dismiss: { urgency: "The offer has a real end date, stated beside the claim." } } } ] },
  // Live, but the card APR has changed since
  { title: "Top cards for students", product: "credit_card", channel: "affiliate_page", partner: "CardCompass Daily", startedDaysAgo: 24, launchInDays: -19, quotesOldCardApr: true, steps: [
    { body: `${PAID}\nThe ClearPath Everyday Card has no annual fee and an ongoing APR of 18.99% to 27.99% variable.`, disclosures: "Subject to credit approval. Annual fee: $0.", decision: { afterHours: 25, by: "daniel", approve: true } } ] },
  // Withdrawn
  { title: "Holiday card giveaway", product: "credit_card", channel: "social", startedDaysAgo: 18, launchInDays: -5, withdrawn: true, steps: [
    { body: "Win a year of groceries when you apply for a ClearPath card." } ] },
];

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const person = (id: string): Actor => ({ kind: "staff", ...STAFF.find((staff) => staff.id === id)! });

async function addAd(tx: Db, ad: SampleAd, partnerIds: Map<string, number>, now: number): Promise<void> {
  const partnerId = ad.partner ? partnerIds.get(ad.partner)! : null;
  const submitter: Actor = ad.partner ? { kind: "partner", partnerId: partnerId!, name: ad.partner } : person("maya");
  let at = now - ad.startedDaysAgo * DAY - 2 * HOUR;
  const [{ id }] = await rows<{ id: number }>(tx,
    `INSERT INTO assets (title, product, channel, partner_id, submitter_name, launch_date, assigned_to, submitted_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [ad.title, ad.product, ad.channel, partnerId, submitter.name, torontoDay(new Date(now + ad.launchInDays * DAY)), ad.assignedTo ?? null, new Date(at)]);
  const [asset] = await rows<Asset>(tx, `${ASSET_SELECT} WHERE a.id = $1`, [id]);

  const currentRates = await getRates(ad.product, tx);
  const oldRates = currentRates.map((rate) => (rate.id === "card_apr" ? { ...rate, ...OLD_CARD_APR } : rate));
  const check = (step: Step, rates = currentRates) => runRules({ ...asset, body: step.body, disclosures: step.disclosures ?? "", rates });

  let status: AssetStatus = "in_review";
  let queuedAt = at;
  let approvedAt: number | null = null;
  for (const [index, step] of ad.steps.entries()) {
    const number = index + 1;
    const disclosures = step.disclosures ?? "";
    const changeNote = step.changeNote ?? "";
    if (index > 0) at += step.afterHours! * HOUR;
    [status, queuedAt] = ["in_review", at];
    const [version] = await rows<{ id: number }>(tx,
      `INSERT INTO versions (asset_id, number, body, disclosures, change_note, check_status, check_note, check_started_at, created_by, created_at)
       VALUES ($1, $2, $3, $4, $5, 'rules_only', 'Sample data: only the fixed rules have run.', $7, $6, $7) RETURNING id`,
      [id, number, step.body, disclosures, changeNote, submitter.name, new Date(at)]);
    const event = { assetId: id, versionId: version.id };
    await logEvent(tx, { ...event, actor: submitter, type: number === 1 ? "submitted" : "revised", detail: number === 1 ? { version: 1 } : { version: number, changeNote }, at: new Date(at) });
    await saveFindings(tx, version.id, check(step, ad.quotesOldCardApr ? oldRates : currentRates));
    await linkRates(tx, id, `${step.body}\n${disclosures}`);

    const { decision } = step;
    if (!decision) continue;
    at += decision.afterHours * HOUR;
    const reviewer = person(decision.by);
    const findings = await rows<{ id: number; ruleId: string; severity: string; quote: string }>(tx, "SELECT id, rule_id, severity, quote FROM findings WHERE version_id = $1 ORDER BY id", [version.id]);
    const accepted: number[] = [];
    for (const finding of findings) {
      const reason = decision.dismiss?.[finding.ruleId];
      const accept = decision.accept?.includes(finding.ruleId);
      if (!accept && !reason) {
        if (decision.approve && finding.severity !== "low") console.warn(`Sample ad "${ad.title}" is approved with an open finding: ${finding.ruleId}`);
        continue;
      }
      if (accept) accepted.push(finding.id);
      await tx.query("UPDATE findings SET decision = $2, decision_reason = $3, decided_by = $4, decided_at = $5 WHERE id = $1",
        [finding.id, accept ? "accepted" : "dismissed", reason ?? null, reviewer.name, new Date(at)]);
      await logEvent(tx, { ...event, actor: reviewer, type: accept ? "finding_accepted" : "finding_dismissed", detail: { findingId: finding.id, ruleId: finding.ruleId, severity: finding.severity, quote: finding.quote, ...(reason && { reason }) }, at: new Date(at) });
    }
    status = decision.approve ? "approved" : "changes_requested";
    if (decision.approve) approvedAt = at;
    await logEvent(tx, {
      ...event, actor: reviewer, type: status as "approved" | "changes_requested", at: new Date(at),
      detail: decision.approve ? { version: number, ...(decision.note && { note: decision.note }), withoutAi: true } : { version: number, note: decision.note, findingIds: accepted },
    });
  }
  if (ad.quotesOldCardApr) {
    const changed = new Date(now - OLD_CARD_APR.changedDaysAgo * DAY);
    [status, queuedAt, at] = ["needs_rereview", changed.getTime(), changed.getTime()];
    const [version] = await rows<{ id: number }>(tx, "SELECT id FROM versions WHERE asset_id = $1 ORDER BY number DESC LIMIT 1", [id]);
    await saveFindings(tx, version.id, check(ad.steps.at(-1)!));
    await tx.query("INSERT INTO asset_rates (asset_id, rate_id) VALUES ($1, 'card_apr') ON CONFLICT DO NOTHING", [id]);
    const current = currentRates.find((rate) => rate.id === "card_apr")!;
    await logEvent(tx, { actor: person("ruth"), assetId: id, versionId: version.id, type: "rereview_opened", detail: { rateId: "card_apr", from: OLD_CARD_APR.display, to: current.display }, at: changed });
  }
  if (ad.withdrawn) {
    status = "withdrawn";
    at += DAY;
    await logEvent(tx, { actor: submitter, assetId: id, type: "withdrawn", at: new Date(at) });
  }
  if (at > now) throw new Error(`Sample ad "${ad.title}" has events in the future.`);
  await tx.query("UPDATE assets SET status = $2, queued_at = $3, approved_at = $4, updated_at = $5 WHERE id = $1",
    [id, status, new Date(queuedAt), approvedAt && new Date(approvedAt), new Date(at)]);
}

export async function seed(): Promise<void> {
  const now = Date.now();
  await transaction(async (tx) => {
    const partnerIds = new Map<string, number>();
    for (const [name, email] of PARTNERS) {
      const [{ id }] = await rows<{ id: number }>(tx, "INSERT INTO partners (name, contact_email, access_token, created_at) VALUES ($1, $2, $3, $4) RETURNING id",
        [name, email, randomBytes(32).toString("base64url"), new Date(now - 60 * DAY)]);
      partnerIds.set(name, id);
      await logEvent(tx, { actor: SYSTEM, type: "partner_added", detail: { partnerId: id, name }, at: new Date(now - 60 * DAY) });
    }
    for (const [id, product, label, percents, display] of RATES) {
      await tx.query("INSERT INTO rates (id, product, label, percents, display, updated_by, updated_at) VALUES ($1, $2, $3, $4, $5, 'Ruth Adler', $6)", [id, product, label, percents, display, new Date(now - (id === "card_apr" ? OLD_CARD_APR.changedDaysAgo : 60) * DAY)]);
    }
    await logEvent(tx, {
      actor: person("ruth"), type: "rate_changed", at: new Date(now - OLD_CARD_APR.changedDaysAgo * DAY),
      detail: { rateId: "card_apr", from: OLD_CARD_APR.display, to: "19.99% to 28.99% variable APR", affected: 1 },
    });
    for (const ad of [...ADS].sort((a, b) => b.startedDaysAgo - a.startedDaysAgo)) await addAd(tx, ad, partnerIds, now);
  });
}
