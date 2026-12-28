/** The audit trail writer. Owned by F1. */
import type { Db } from "./db";
import type { Actor, EventType } from "./types";

/**
 * Adds one row to `events`. Takes the transaction, so a change and its record succeed or fail together.
 * Copies the actor's name and role into the row. Partners are recorded with the role "partner".
 *
 * `detail` by type:
 *   submitted, revised      { version, changeNote? }
 *   check_completed/failed  { version, findings, note? }
 *   assigned                { to }
 *   finding_*               { findingId, ruleId, severity, quote, reason? }
 *   changes_requested       { version, note, findingIds }
 *   approved                { version, note?, withoutAi }
 *   rate_changed            { rateId, from, to, affected }
 *   rereview_opened         { rateId, from, to }
 *   partner_*               { partnerId, name }   never the link itself
 */
export async function logEvent(tx: Db, entry: { actor: Actor; type: EventType; assetId?: number; versionId?: number; detail?: Record<string, unknown> }): Promise<void> { throw new Error("F1"); }
