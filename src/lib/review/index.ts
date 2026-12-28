/** Review decisions. Owned by C1. Every function checks permission, locks the asset row and logs an event. */
import { assertCan } from "../core/actors";
import { effectiveCheckStatus, TIMED_OUT_NOTE } from "../core/checks";
import { db, rows, transaction, type Db } from "../core/db";
import { AppError } from "../core/errors";
import { logEvent } from "../core/events";
import { STATUS_LABEL } from "../core/format";
import type { Actor, AssetStatus, CheckStatus, Decision, Finding, Severity } from "../core/types";

/** Statuses in which compliance may decide. */
export function isReviewable(status: AssetStatus): boolean {
  return status === "in_review" || status === "needs_rereview";
}

interface LockedVersion { id: number; assetId: number; number: number; checkStatus: CheckStatus; checkStartedAt: Date }

/**
 * Locks the ad, then the version, and confirms that a decision is allowed.
 * The version lock makes a running AI check finish saving first, so its findings are never missed.
 */
async function lockForDecision(tx: Db, versionId: number): Promise<LockedVersion> {
  const [asset] = await rows<{ id: number; status: AssetStatus }>(tx,
    "SELECT id, status FROM assets WHERE id = (SELECT asset_id FROM versions WHERE id = $1) FOR UPDATE", [versionId]);
  if (!asset) throw new AppError("not_found", "We couldn't find that ad.");
  const [version] = await rows<LockedVersion>(tx,
    "SELECT id, asset_id, number, check_status, check_started_at FROM versions WHERE asset_id = $1 ORDER BY number DESC LIMIT 1 FOR UPDATE", [asset.id]);
  if (version.id !== versionId) throw new AppError("stale", `Version ${version.number} has arrived since you opened this page. Reload to review it.`);
  if (!isReviewable(asset.status)) throw new AppError("wrong_status", `This ad was already moved to "${STATUS_LABEL[asset.status]}". Reload to see it.`);
  return version;
}

const FINDING_EVENT = { accepted: "finding_accepted", dismissed: "finding_dismissed", open: "finding_reopened" } as const;

/**
 * Records a decision on one finding.
 * - Only on the latest version, while the ad is in_review or needs_rereview. Otherwise "stale" or "wrong_status".
 * - "dismissed" needs a reason of at least 5 characters. The name and reason stay on record.
 * - "open" undoes an earlier decision, clears its fields and logs finding_reopened.
 * Repeating the current decision changes nothing and logs nothing.
 */
export async function decideFinding(findingId: number, choice: { decision: "accepted" } | { decision: "dismissed"; reason: string } | { decision: "open" }, actor: Actor): Promise<void> {
  assertCan(actor, "finding.decide");
  const reason = choice.decision === "dismissed" ? choice.reason.trim() : null;
  if (reason !== null && reason.length < 5) {
    const message = "Give a reason of at least 5 characters.";
    throw new AppError("invalid", message, { reason: message });
  }
  await transaction(async (tx) => {
    const [target] = await rows<{ versionId: number }>(tx, "SELECT version_id FROM findings WHERE id = $1", [findingId]);
    if (!target) throw new AppError("not_found", "We couldn't find that finding.");
    const version = await lockForDecision(tx, target.versionId);
    const [finding] = await rows<{ ruleId: string; severity: Severity; quote: string; decision: Decision; decisionReason: string | null }>(tx,
      "SELECT rule_id, severity, quote, decision, decision_reason FROM findings WHERE id = $1", [findingId]);
    if (finding.decision === choice.decision && finding.decisionReason === reason) return;
    const decided = choice.decision !== "open";
    await tx.query("UPDATE findings SET decision = $2, decision_reason = $3, decided_by = $4, decided_at = CASE WHEN $5 THEN now() END WHERE id = $1",
      [findingId, choice.decision, reason, decided ? actor.name : null, decided]);
    await logEvent(tx, {
      actor, assetId: version.assetId, versionId: version.id, type: FINDING_EVENT[choice.decision],
      detail: { findingId, ruleId: finding.ruleId, severity: finding.severity, quote: finding.quote, ...(reason && { reason }) },
    });
  });
}

export interface ApprovalState {
  canApprove: boolean;
  /** Shown beside a disabled button, e.g. "2 findings still need a decision." */
  blockers: string[];
  /** True when the AI did not run. The reviewer must tick a box saying so. */
  needsAiAcknowledgement: boolean;
}
/**
 * Pure approval rules, used by the screen and again on the server:
 * - status is in_review or needs_rereview
 * - the check is not pending
 * - no high or medium finding is open
 * - no finding of any severity is accepted: accepted means a change is needed
 * Open low findings do not block.
 */
export function approvalState(status: AssetStatus, check: CheckStatus, findings: Pick<Finding, "severity" | "decision">[]): ApprovalState {
  const blockers: string[] = [];
  if (!isReviewable(status)) blockers.push("This ad isn't waiting for review.");
  if (check === "pending") blockers.push("The AI check is still running.");
  const open = findings.filter((finding) => finding.decision === "open" && finding.severity !== "low").length;
  if (open) blockers.push(open === 1 ? "1 finding still needs a decision." : `${open} findings still need a decision.`);
  const accepted = findings.filter((finding) => finding.decision === "accepted").length;
  if (accepted) blockers.push(accepted === 1 ? "1 accepted finding must be fixed first." : `${accepted} accepted findings must be fixed first.`);
  return { canApprove: blockers.length === 0, blockers, needsAiAcknowledgement: check === "rules_only" };
}

/**
 * Approves the version on screen.
 * versionId must be the latest, else "stale". Re-runs approvalState inside the transaction, else "blocked".
 * Sets approved and approved_at. Logs "approved" with withoutAi when the AI did not run, ownAd when the approver sent any version of it,
 * and ownEdits when they changed the submitter's latest version themselves.
 */
export async function approve(versionId: number, options: { note?: string; acknowledgeNoAi: boolean }, actor: Actor): Promise<void> {
  assertCan(actor, "asset.decide");
  await transaction(async (tx) => {
    const version = await lockForDecision(tx, versionId);
    const check = effectiveCheckStatus(version, new Date());
    const findings = await rows<{ severity: Severity; decision: Decision }>(tx, "SELECT severity, decision FROM findings WHERE version_id = $1", [versionId]);
    // lockForDecision has already confirmed the status.
    const state = approvalState("in_review", check, findings);
    if (!state.canApprove) throw new AppError("blocked", state.blockers.join(" "));
    if (state.needsAiAcknowledgement && !options.acknowledgeNoAi) throw new AppError("blocked", "Confirm that you reviewed this without the AI check.");
    if (check !== version.checkStatus) {
      // The AI job died. Close it, so a late result cannot add findings to an approved ad.
      await tx.query("UPDATE versions SET check_status = $2, check_note = $3 WHERE id = $1", [versionId, check, TIMED_OUT_NOTE]);
    }
    await tx.query("UPDATE assets SET status = 'approved', approved_at = now(), updated_at = now() WHERE id = $1", [version.assetId]);
    const note = options.note?.trim();
    const [{ ownAd, ownEdits }] = await rows<{ ownAd: boolean; ownEdits: boolean }>(tx,
      `SELECT coalesce(bool_or(type <> 'edited'), false) AS own_ad,
              coalesce(bool_or(type = 'edited' AND id > (SELECT max(id) FROM events WHERE asset_id = $1 AND type IN ('submitted', 'revised'))), false) AS own_edits
       FROM events WHERE asset_id = $1 AND type IN ('submitted', 'revised', 'edited') AND actor_kind = $2 AND actor_name = $3`, [version.assetId, actor.kind, actor.name]);
    await logEvent(tx, { actor, assetId: version.assetId, versionId, type: "approved", detail: { version: version.number, ...(note && { note }), withoutAi: check === "rules_only", ...(ownAd && { ownAd }), ...(ownEdits && { ownEdits }) } });
  });
}

/** Sends the ad back. Needs at least one accepted finding or a note of 5 characters. Sets changes_requested. */
export async function requestChanges(versionId: number, note: string, actor: Actor): Promise<void> {
  assertCan(actor, "asset.decide");
  await transaction(async (tx) => {
    const version = await lockForDecision(tx, versionId);
    const accepted = await rows<{ id: number }>(tx, "SELECT id FROM findings WHERE version_id = $1 AND decision = 'accepted' ORDER BY id", [versionId]);
    if (accepted.length === 0 && note.trim().length < 5) {
      const message = "Accept a finding, or write a note that says what to change.";
      throw new AppError("invalid", message, { note: message });
    }
    await tx.query("UPDATE assets SET status = 'changes_requested', updated_at = now() WHERE id = $1", [version.assetId]);
    await logEvent(tx, { actor, assetId: version.assetId, versionId, type: "changes_requested", detail: { version: version.number, note: note.trim(), findingIds: accepted.map(({ id }) => id) } });
  });
}

export interface LastDecision { type: "approved" | "changes_requested"; versionId: number; versionNumber: number; note: string; by: string; at: Date; ownAd: boolean; ownEdits: boolean }
/** The most recent approval or request for changes, with its note. Null when the ad has never been decided. Staff only: it names the reviewer. */
export async function lastDecision(assetId: number): Promise<LastDecision | null> {
  const [found] = await rows<LastDecision>(db(),
    `SELECT e.type, e.version_id, v.number AS version_number, coalesce(e.detail->>'note', '') AS note, e.actor_name AS by, e.created_at AS at,
            coalesce((e.detail->>'ownAd')::boolean, false) AS own_ad, coalesce((e.detail->>'ownEdits')::boolean, false) AS own_edits
     FROM events e JOIN versions v ON v.id = e.version_id
     WHERE e.asset_id = $1 AND e.type IN ('approved', 'changes_requested') ORDER BY e.id DESC LIMIT 1`, [assetId]);
  return found ?? null;
}

/** What the newest version is compared with: the submitter's own version when a reviewer has edited it since, else the one before. */
export function comparedWith<T extends { byReviewer: boolean }>([latest, ...older]: T[]): T | undefined {
  return latest?.byReviewer ? older.find((version) => !version.byReviewer) : older[0];
}

export interface TextPart { text: string; findingIds: number[] }

/** Where a quote appears. Tolerates different case, spacing and quotation marks. */
function occurrences(text: string, quote: string): [number, number][] {
  const pattern = quote.trim().split(/\s+/).map((word) => word
    .replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")
    .replace(/['\u2018\u2019]/g, "['\u2018\u2019]")
    .replace(/["\u201c\u201d]/g, '["\u201c\u201d]')).join("\\s+");
  const find = (source: string) => [...text.matchAll(new RegExp(source, "giu"))].map((match): [number, number] => [match.index, match.index + match[0].length]);
  // Whole words and numbers first, so "0% APR" does not light up inside "10% APR".
  const whole = find(`(?<![\\p{L}\\p{N}]|\\p{N}[.,])${pattern}(?![\\p{L}\\p{N}]|[.,]\\p{N})`);
  return whole.length > 0 ? whole : find(pattern);
}

/** Splits copy into plain and highlighted parts. Handles overlapping quotes, and highlights every occurrence. Joining the parts returns the original text. */
export function highlight(text: string, findings: Pick<Finding, "id" | "quote">[]): TextPart[] {
  const spans = findings.filter(({ quote }) => quote.trim()).flatMap(({ id, quote }) => occurrences(text, quote).map(([start, end]) => ({ id, start, end })));
  const edges = [...new Set([0, text.length, ...spans.flatMap(({ start, end }) => [start, end])])].sort((a, b) => a - b);
  return edges.slice(1).map((end, index) => {
    const start = edges[index];
    return { text: text.slice(start, end), findingIds: [...new Set(spans.filter((span) => span.start <= start && span.end >= end).map(({ id }) => id))] };
  });
}
