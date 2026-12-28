/** Review decisions. Owned by C1. Every function checks permission, locks the asset row and logs an event. */
import type { Actor, AssetStatus, CheckStatus, Finding } from "../core/types";

/**
 * Records a decision on one finding.
 * - Only on the latest version, while the ad is in_review or needs_rereview. Otherwise "stale" or "wrong_status".
 * - "dismissed" needs a reason of at least 5 characters. The name and reason stay on record.
 * - "open" undoes an earlier decision, clears its fields and logs finding_reopened.
 */
export async function decideFinding(findingId: number, choice: { decision: "accepted" } | { decision: "dismissed"; reason: string } | { decision: "open" }, actor: Actor): Promise<void> { throw new Error("C1"); }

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
export function approvalState(status: AssetStatus, check: CheckStatus, findings: Finding[]): ApprovalState { throw new Error("C1"); }

/**
 * Approves the version on screen.
 * versionId must be the latest, else "stale". Re-runs approvalState inside the transaction, else "blocked".
 * Sets approved and approved_at. Logs "approved" with withoutAi when the AI did not run.
 */
export async function approve(versionId: number, options: { note?: string; acknowledgeNoAi: boolean }, actor: Actor): Promise<void> { throw new Error("C1"); }

/** Sends the ad back. Needs at least one accepted finding or a note of 5 characters. Sets changes_requested. */
export async function requestChanges(versionId: number, note: string, actor: Actor): Promise<void> { throw new Error("C1"); }

export interface TextPart { text: string; findingIds: number[] }
/** Splits copy into plain and highlighted parts. Handles overlapping quotes, and highlights every occurrence. Joining the parts returns the original text. */
export function highlight(text: string, findings: Pick<Finding, "id" | "quote">[]): TextPart[] { throw new Error("C1"); }
