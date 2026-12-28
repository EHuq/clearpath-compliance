/** The audit trail writer. Owned by F1. */
import { actorRole } from "./actors";
import type { Db } from "./db";
import type { Actor, EventType } from "./types";

/**
 * Adds one row to `events`. Takes the transaction, so a change and its record succeed or fail together.
 * Copies the actor's name and role into the row. Partners are recorded with the role "partner".
 *
 * `detail` by type:
 *   submitted, revised      { version, changeNote? }
 *   edited                  { version, changeNote? }   a reviewer changed the ad during review. Its status stays the same
 *   check_completed/failed  { version, findings, note? }
 *   assigned                { to }
 *   finding_*               { findingId, ruleId, severity, quote, reason? }
 *   changes_requested       { version, note, findingIds }
 *   approved                { version, note?, withoutAi, ownAd?, ownEdits? }   ownAd: the approver also sent a version. ownEdits: it holds their edits
 *   rate_changed            { rateId, from, to, affected }
 *   rereview_opened         { rateId, from, to }
 *   partner_*               { partnerId, name }   never the link itself
 *
 * `at` is for sample data only.
 */
export async function logEvent(tx: Db, entry: { actor: Actor; type: EventType; assetId?: number; versionId?: number; detail?: Record<string, unknown>; at?: Date }): Promise<void> {
  const { actor } = entry;
  await tx.query(
    `INSERT INTO events (asset_id, version_id, actor_kind, actor_name, actor_role, type, detail, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, coalesce($8, now()))`,
    [entry.assetId ?? null, entry.versionId ?? null, actor.kind, actor.name, actorRole(actor), entry.type, entry.detail ?? {}, entry.at ?? null],
  );
}
