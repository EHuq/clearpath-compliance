/** Reading, submitting and revising ads. Owned by F1. Used by B1, B2, C1 and D1. */
import type { Db } from "./db";
import type { Actor, Asset, Finding, RevisionInput, SubmissionInput, UploadedImage, Version } from "./types";

/** 1 becomes "CP-1001". */
export function assetRef(id: number): string { return `CP-${1000 + id}`; }
/** "CP-1001" becomes 1. Returns null for anything else. */
export function parseRef(ref: string): number | null { throw new Error("F1"); }

/** Text fields that open every asset query: joins the partner name, derives `source` and `ref`. Other lanes add WHERE and ORDER BY. */
export const ASSET_SELECT: string = "F1";

export interface AssetDetail {
  asset: Asset;
  versions: Version[];  // newest first, never empty
  findings: Finding[];  // for all versions, high severity first
}

/** One ad with its history. Returns null when missing. Partners must pass partnerId, and get null for anyone else's ad. */
export async function getAsset(id: number, scope?: { partnerId: number }): Promise<AssetDetail | null> { throw new Error("F1"); }

/**
 * Validates an upload. Checks size and the file's first bytes, not the name or the browser's type.
 * Returns undefined when no file was chosen. Throws AppError("invalid") naming the limit or the accepted formats.
 */
export async function readImage(file: FormDataEntryValue | null): Promise<UploadedImage | undefined> { throw new Error("F1"); }

/**
 * Creates an ad and its first version.
 * 1. assertCan(asset.submit). Partners always get partner_id from the actor and channel "affiliate_page".
 * 2. In one transaction: insert asset, version 1 (check_status pending) and rule findings; link rates; log "submitted".
 * 3. After the commit: schedule finishChecks(versionId) with Next's after(), so the submitter does not wait for the AI.
 * Returns the ad's ref.
 */
export async function submitAsset(input: SubmissionInput, actor: Actor): Promise<{ ref: string }> { throw new Error("F1"); }

/**
 * Adds the next version of an existing ad.
 * 1. assertCan(asset.revise). A partner may only revise its own ads.
 * 2. Lock the asset row. Allowed from changes_requested and needs_rereview, else AppError("wrong_status").
 * 3. expectedVersionId must be the latest version, else AppError("stale").
 * 4. Reject content identical to the last version: AppError("invalid", "Nothing has changed since version N.").
 * 5. Insert the version and rule findings, set status in_review and queued_at now, relink rates, log "revised".
 * 6. Schedule finishChecks as above.
 */
export async function submitRevision(assetId: number, expectedVersionId: number, input: RevisionInput, actor: Actor): Promise<void> { throw new Error("F1"); }

/** Closes an ad that is no longer needed. Allowed from any status except withdrawn. Logs "withdrawn". */
export async function withdrawAsset(assetId: number, actor: Actor): Promise<void> { throw new Error("F1"); }

/** Replaces asset_rates for an ad with the rates whose percentages appear in its text. Runs inside submit and revise. */
export async function linkRates(tx: Db, assetId: number, text: string): Promise<void> { throw new Error("F1"); }
