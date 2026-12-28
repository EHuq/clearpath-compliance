/** Joins the rule engine (A1) and the AI check (A2) to the database. Owned by F1. */
import { runAiCheck } from "../checks/ai";
import { runRules } from "../checks/rules";
import { getRates } from "../rates";
import { assertCan, SYSTEM } from "./actors";
import { db, rows, transaction, type Db } from "./db";
import { defer } from "./defer";
import { AppError } from "./errors";
import { logEvent } from "./events";
import type { Actor, Channel, CheckInput, CheckStatus, ImageType, NewFinding, Product, Severity, Source } from "./types";

export interface DraftCheck { status: Exclude<CheckStatus, "pending">; note: string | null; findings: NewFinding[] }

const PENDING_LIMIT_MS = 2 * 60 * 1000;
export const TIMED_OUT_NOTE = "The AI check did not finish. The fixed rules still ran.";

/**
 * Checks a draft without saving it. Used by the intake form and the affiliate portal.
 * The AI result is cached, so submitting the same content is instant.
 * Never throws because of the AI: it returns status "rules_only" and a note.
 */
export async function checkDraft(input: CheckInput): Promise<DraftCheck> {
  const rules = runRules(input);
  const ai = await runAiCheck(input);
  if (ai.status === "failed") return { status: "rules_only", note: ai.note, findings: mergeFindings(rules, []) };
  return { status: "complete", note: null, findings: mergeFindings(rules, ai.findings) };
}

interface CheckRow {
  assetId: number; number: number; body: string; disclosures: string; image: Buffer | null; imageType: ImageType | null;
  checkStatus: CheckStatus; product: Product; channel: Channel; source: Source;
}

/**
 * Finishes the AI half for a saved version. Does nothing if the version is no longer pending.
 * The AI call happens outside any transaction; saving happens in one.
 */
export async function finishChecks(versionId: number): Promise<void> {
  const [version] = await rows<CheckRow>(db(),
    `SELECT v.asset_id, v.number, v.body, v.disclosures, v.image, v.image_type, v.check_status, a.product, a.channel,
            CASE WHEN a.partner_id IS NULL THEN 'internal' ELSE 'affiliate' END AS source
     FROM versions v JOIN assets a ON a.id = v.asset_id WHERE v.id = $1`, [versionId]);
  if (!version || version.checkStatus !== "pending") return;

  const ai = await runAiCheck({
    product: version.product, channel: version.channel, source: version.source,
    body: version.body, disclosures: version.disclosures, rates: await getRates(version.product),
    image: version.image && version.imageType ? { data: version.image, type: version.imageType } : undefined,
  });

  await transaction(async (tx) => {
    const [current] = await rows<{ checkStatus: CheckStatus }>(tx, "SELECT check_status FROM versions WHERE id = $1 FOR UPDATE", [versionId]);
    if (current.checkStatus !== "pending") return;
    const target = { actor: SYSTEM, assetId: version.assetId, versionId };
    if (ai.status === "failed") {
      await tx.query("UPDATE versions SET check_status = 'rules_only', check_note = $2 WHERE id = $1", [versionId, ai.note]);
      await logEvent(tx, { ...target, type: "check_failed", detail: { version: version.number, note: ai.note } });
      return;
    }
    const saved = await rows<NewFinding>(tx, "SELECT rule_id, origin, severity, location, quote, explanation, suggested_fix FROM findings WHERE version_id = $1", [versionId]);
    const added = mergeFindings(saved, ai.findings).filter((finding) => finding.origin === "ai");
    await saveFindings(tx, versionId, added);
    await tx.query("UPDATE versions SET check_status = 'complete', check_note = NULL WHERE id = $1", [versionId]);
    await logEvent(tx, { ...target, type: "check_completed", detail: { version: version.number, findings: added.length } });
  });
}

/** Reviewer asks for the AI check again. Only from rules_only, or pending for over 2 minutes. The check itself runs in the background. */
export async function retryChecks(versionId: number, actor: Actor): Promise<void> {
  assertCan(actor, "check.retry");
  await transaction(async (tx) => {
    const [version] = await rows<{ checkStatus: CheckStatus; checkStartedAt: Date }>(tx, "SELECT check_status, check_started_at FROM versions WHERE id = $1 FOR UPDATE", [versionId]);
    if (!version) throw new AppError("not_found", "This ad no longer exists.");
    if (effectiveCheckStatus(version, new Date()) !== "rules_only") throw new AppError("wrong_status", "The AI check is already running or finished.");
    await tx.query("UPDATE versions SET check_status = 'pending', check_note = NULL, check_started_at = now() WHERE id = $1", [versionId]);
  });
  defer(() => finishChecks(versionId));
}

/** A pending check older than 2 minutes counts as rules_only, so a crashed job never blocks a review. */
export function effectiveCheckStatus(version: { checkStatus: CheckStatus; checkStartedAt: Date }, now: Date): CheckStatus {
  const expired = version.checkStatus === "pending" && now.getTime() - version.checkStartedAt.getTime() > PENDING_LIMIT_MS;
  return expired ? "rules_only" : version.checkStatus;
}

const RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 };

/** Drops an AI finding when a rule finding has the same rule and overlapping quote. Sorts high, medium, low and otherwise keeps order. */
export function mergeFindings(rules: NewFinding[], ai: NewFinding[]): NewFinding[] {
  const repeated = (finding: NewFinding) => rules.some((rule) => {
    if (rule.ruleId !== finding.ruleId) return false;
    const [a, b] = [normaliseQuote(rule.quote), normaliseQuote(finding.quote)];
    return a.includes(b) || b.includes(a);
  });
  return [...rules, ...ai.filter((finding) => !repeated(finding))].sort((a, b) => RANK[a.severity] - RANK[b.severity]);
}

/**
 * Inserts findings for a version, skipping duplicates.
 * Sets prior_finding_id when the same rule and quote were dismissed on an earlier version. The new finding still starts open.
 */
export async function saveFindings(tx: Db, versionId: number, findings: NewFinding[]): Promise<void> {
  if (findings.length === 0) return;
  const dismissed = await rows<{ id: number; ruleId: string; quote: string }>(tx,
    `SELECT f.id, f.rule_id, f.quote FROM findings f
     JOIN versions old ON old.id = f.version_id JOIN versions new ON new.id = $1
     WHERE old.asset_id = new.asset_id AND old.number < new.number AND f.decision = 'dismissed'
     ORDER BY old.number DESC`, [versionId]);
  for (const finding of findings) {
    const prior = dismissed.find((old) => old.ruleId === finding.ruleId && normaliseQuote(old.quote) === normaliseQuote(finding.quote));
    await tx.query(
      `INSERT INTO findings (version_id, rule_id, origin, severity, location, quote, explanation, suggested_fix, prior_finding_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (version_id, rule_id, location, quote) DO NOTHING`,
      [versionId, finding.ruleId, finding.origin, finding.severity, finding.location, finding.quote, finding.explanation, finding.suggestedFix, prior?.id ?? null]);
  }
}

/** Lowercases, collapses whitespace and straightens quotation marks. Used wherever two quotes are compared. */
export function normaliseQuote(quote: string): string {
  return quote.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").trim();
}
