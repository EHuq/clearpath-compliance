/** Joins the rule engine (A1) and the AI check (A2) to the database. Owned by F1. */
import type { Db } from "./db";
import type { Actor, CheckInput, CheckStatus, NewFinding } from "./types";

export interface DraftCheck { status: Exclude<CheckStatus, "pending">; note: string | null; findings: NewFinding[] }

/**
 * Checks a draft without saving it. Used by the intake form and the affiliate portal.
 * Runs runRules, then runAiCheck, and merges them. The AI result is cached, so submitting the same content is instant.
 * Never throws because of the AI: it returns status "rules_only" and a note.
 */
export async function checkDraft(input: CheckInput): Promise<DraftCheck> { throw new Error("F1"); }

/**
 * Finishes the AI half for a saved version.
 * - Does nothing if the version is no longer pending.
 * - Calls runAiCheck outside any transaction.
 * - Then, in one transaction: save findings, set check_status and check_note, log check_completed or check_failed.
 */
export async function finishChecks(versionId: number): Promise<void> { throw new Error("F1"); }

/** Reviewer asks for the AI check again. Only from rules_only, or pending for over 2 minutes. Sets pending and check_started_at, then runs finishChecks. */
export async function retryChecks(versionId: number, actor: Actor): Promise<void> { throw new Error("F1"); }

/** A pending check older than 2 minutes counts as rules_only, so a crashed job never blocks a review. */
export function effectiveCheckStatus(version: { checkStatus: CheckStatus; checkStartedAt: Date }, now: Date): CheckStatus { throw new Error("F1"); }

/**
 * Drops an AI finding when a rule finding has the same rule and overlapping quote. Rules win because they are repeatable.
 * Sorts high, medium, low, then by position in the text.
 */
export function mergeFindings(rules: NewFinding[], ai: NewFinding[]): NewFinding[] { throw new Error("F1"); }

/**
 * Inserts findings for a version, skipping duplicates.
 * Sets prior_finding_id when the same rule and normalised quote were dismissed on an earlier version.
 * The new finding still starts open: the words may be the same while the ad around them changed.
 */
export async function saveFindings(tx: Db, versionId: number, findings: NewFinding[]): Promise<void> { throw new Error("F1"); }

/** Lowercases, collapses whitespace and straightens quotation marks. Used wherever two quotes are compared. */
export function normaliseQuote(quote: string): string { throw new Error("F1"); }
