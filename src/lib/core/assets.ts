/** Reading, submitting and revising ads. Owned by F1. Used by B1, B2, C1 and D1. */
import { matchRates, runRules } from "../checks/rules";
import { getRates } from "../rates";
import { assertCan, can } from "./actors";
import { finishChecks, saveFindings } from "./checks";
import { db, rows, transaction, type Db } from "./db";
import { defer } from "./defer";
import { AppError } from "./errors";
import { logEvent } from "./events";
import {
  MAX_IMAGE_BYTES,
  type Actor, type Asset, type EditInput, type Finding, type ImageType, type RevisionInput, type SubmissionInput, type UploadedImage, type Version,
} from "./types";

/** 1 becomes "CP-1001". */
export function assetRef(id: number): string {
  return `CP-${1000 + id}`;
}
/** "CP-1001" becomes 1. Returns null for anything else. */
export function parseRef(ref: string): number | null {
  const match = /^CP-(\d{4,9})$/i.exec(ref);
  const id = match ? Number(match[1]) - 1000 : 0;
  return id > 0 ? id : null;
}

/** The start of every asset query. Other lanes add WHERE and ORDER BY; `a` is the asset and `p` the partner. */
export const ASSET_SELECT = `
  SELECT a.id, 'CP-' || (1000 + a.id) AS ref, a.title, a.product, a.channel,
         CASE WHEN a.partner_id IS NULL THEN 'internal' ELSE 'affiliate' END AS source,
         a.partner_id, p.name AS partner_name, a.submitter_name, a.launch_date, a.status, a.assigned_to,
         a.submitted_at, a.queued_at, a.approved_at
  FROM assets a LEFT JOIN partners p ON p.id = a.partner_id`;

const VERSION_COLUMNS = `id, asset_id, number, body, disclosures, image IS NOT NULL AS has_image, change_note,
  check_status, check_note, check_started_at, created_by, created_at,
  EXISTS (SELECT 1 FROM events e WHERE e.asset_id = versions.asset_id AND e.version_id = versions.id AND e.type = 'edited') AS by_reviewer`;

export interface AssetDetail {
  asset: Asset;
  versions: Version[]; // newest first, never empty
  findings: Finding[]; // for all versions, high severity first
}

/** One ad with its history. Returns null when missing. Partners must pass partnerId, and get null for anyone else's ad. */
export async function getAsset(id: number, scope?: { partnerId: number }): Promise<AssetDetail | null> {
  const [asset] = await rows<Asset>(db(), `${ASSET_SELECT} WHERE a.id = $1 AND ($2::bigint IS NULL OR a.partner_id = $2)`, [id, scope?.partnerId ?? null]);
  if (!asset) return null;
  const versions = await rows<Version>(db(), `SELECT ${VERSION_COLUMNS} FROM versions WHERE asset_id = $1 ORDER BY number DESC`, [id]);
  const found = await rows<Omit<Finding, "prior"> & { priorReason: string | null; priorBy: string; priorNumber: number }>(db(),
    `SELECT f.id, f.version_id, f.rule_id, f.origin, f.severity, f.location, f.quote, f.explanation, f.suggested_fix,
            f.decision, f.decision_reason, f.decided_by, f.decided_at,
            old.decision_reason AS prior_reason, old.decided_by AS prior_by, oldv.number AS prior_number
     FROM findings f JOIN versions v ON v.id = f.version_id
     LEFT JOIN findings old ON old.id = f.prior_finding_id LEFT JOIN versions oldv ON oldv.id = old.version_id
     WHERE v.asset_id = $1
     ORDER BY array_position(ARRAY['high', 'medium', 'low'], f.severity), f.id`, [id]);
  const findings = found.map(({ priorReason, priorBy, priorNumber, ...finding }) => ({
    ...finding,
    prior: priorReason === null ? null : { reason: priorReason, by: priorBy, versionNumber: priorNumber },
  }));
  return { asset, versions, findings };
}

/** The image bytes of a version, for /api/images. Null when missing or not this partner's. */
export async function getImage(versionId: number, scope?: { partnerId: number }): Promise<UploadedImage | null> {
  const [found] = await rows<{ data: Buffer; type: ImageType }>(db(),
    `SELECT v.image AS data, v.image_type AS type FROM versions v JOIN assets a ON a.id = v.asset_id
     WHERE v.id = $1 AND v.image IS NOT NULL AND ($2::bigint IS NULL OR a.partner_id = $2)`, [versionId, scope?.partnerId ?? null]);
  return found ?? null;
}

function imageType(data: Buffer): ImageType | null {
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (data.toString("latin1", 0, 4) === "RIFF" && data.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

/** Validates an upload by size and first bytes, not by name. Returns undefined when no file was chosen. */
export async function readImage(file: FormDataEntryValue | null): Promise<UploadedImage | undefined> {
  if (!file || typeof file === "string" || file.size === 0) return undefined;
  const refuse = (message: string) => new AppError("invalid", message, { image: message });
  if (file.size > MAX_IMAGE_BYTES) throw refuse("The image is over 3 MB. Choose a smaller one.");
  const data = Buffer.from(await file.arrayBuffer());
  const type = imageType(data);
  if (!type) throw refuse("Use a PNG, JPEG or WebP image.");
  return { data, type };
}

/** Saves a version with its rule findings, linked rates and event. Runs inside submit, revise and edit. */
async function addVersion(tx: Db, asset: Asset, number: number, content: { body: string; disclosures: string; image?: UploadedImage; changeNote: string }, actor: Actor, type: "submitted" | "revised" | "edited"): Promise<number> {
  const [version] = await rows<{ id: number }>(tx,
    `INSERT INTO versions (asset_id, number, body, disclosures, image, image_type, change_note, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [asset.id, number, content.body, content.disclosures, content.image?.data ?? null, content.image?.type ?? null, content.changeNote, actor.name]);
  await saveFindings(tx, version.id, runRules({ ...asset, body: content.body, disclosures: content.disclosures, rates: await getRates(asset.product, tx) }));
  await linkRates(tx, asset.id, `${content.body}\n${content.disclosures}`);
  await logEvent(tx, {
    actor, assetId: asset.id, versionId: version.id, type,
    detail: { version: number, ...(type !== "submitted" && content.changeNote && { changeNote: content.changeNote }) },
  });
  return version.id;
}

/**
 * Creates an ad and its first version, then schedules the AI check so the submitter does not wait for it.
 * Partners always submit as themselves, on the affiliate_page channel.
 */
export async function submitAsset(input: SubmissionInput, actor: Actor): Promise<{ ref: string; versionId: number }> {
  assertCan(actor, "asset.submit");
  const partnerId = actor.kind === "partner" ? actor.partnerId : null;
  const saved = await transaction(async (tx) => {
    const [{ id }] = await rows<{ id: number }>(tx,
      `INSERT INTO assets (title, product, channel, partner_id, submitter_name, launch_date) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [input.title, input.product, partnerId ? "affiliate_page" : input.channel, partnerId, actor.name, input.launchDate]);
    const [asset] = await rows<Asset>(tx, `${ASSET_SELECT} WHERE a.id = $1`, [id]);
    return { ref: asset.ref, versionId: await addVersion(tx, asset, 1, { ...input, changeNote: "" }, actor, "submitted") };
  });
  defer(() => finishChecks(saved.versionId));
  return saved;
}

/** Locks an ad for a change by its submitter. Partners reach only their own ads, marketers only internal ones, and leads all of them. */
async function lockForSubmitter(tx: Db, assetId: number, actor: Actor): Promise<Asset> {
  const [asset] = await rows<Asset>(tx, `${ASSET_SELECT} WHERE a.id = $1 FOR UPDATE OF a`, [assetId]);
  if (!asset || (actor.kind === "partner" && asset.partnerId !== actor.partnerId)) throw new AppError("not_found", "We couldn't find that ad.");
  if (asset.partnerId !== null && actor.kind !== "partner" && !can(actor, "partner.manage")) throw new AppError("forbidden", `Only ${asset.partnerName} can change this ad.`);
  return asset;
}

/** Adds the next version of an existing ad. See plan/workflows.md for the rules. */
export async function submitRevision(assetId: number, expectedVersionId: number, input: RevisionInput, actor: Actor): Promise<{ versionId: number }> {
  assertCan(actor, "asset.revise");
  const versionId = await transaction(async (tx) => {
    const asset = await lockForSubmitter(tx, assetId, actor);
    const [last] = await rows<{ id: number; number: number; body: string; disclosures: string; image: Buffer | null; imageType: ImageType | null }>(tx,
      "SELECT id, number, body, disclosures, image, image_type FROM versions WHERE asset_id = $1 ORDER BY number DESC LIMIT 1", [assetId]);
    if (last.id !== expectedVersionId) throw new AppError("stale", `Version ${last.number} was already submitted. Reload to see it.`);
    if (asset.status !== "changes_requested" && asset.status !== "needs_rereview") throw new AppError("wrong_status", "This ad isn't waiting for changes.");

    const previous = last.image && last.imageType ? { data: last.image, type: last.imageType } : undefined;
    const image = input.image ?? (input.keepImage ? previous : undefined);
    const sameImage = image && previous ? image.data.equals(previous.data) : image === previous;
    if (sameImage && input.body === last.body && input.disclosures === last.disclosures) {
      throw new AppError("invalid", `Nothing has changed since version ${last.number}.`);
    }
    await tx.query("UPDATE assets SET status = 'in_review', queued_at = now(), updated_at = now() WHERE id = $1", [assetId]);
    return addVersion(tx, asset, last.number + 1, { body: input.body, disclosures: input.disclosures, changeNote: input.changeNote, image }, actor, "revised");
  });
  defer(() => finishChecks(versionId));
  return { versionId };
}

/**
 * Saves a reviewer's own changes to an ad they are reviewing as its next version, and checks it like any other.
 * The ad keeps its status, place in the queue and image, and still needs an approval. The submitter's version stays on record.
 */
export async function editInReview(assetId: number, expectedVersionId: number, input: EditInput, actor: Actor): Promise<{ versionId: number }> {
  assertCan(actor, "asset.edit");
  const versionId = await transaction(async (tx) => {
    const [asset] = await rows<Asset>(tx, `${ASSET_SELECT} WHERE a.id = $1 FOR UPDATE OF a`, [assetId]);
    if (!asset) throw new AppError("not_found", "We couldn't find that ad.");
    const [last] = await rows<{ id: number; number: number; body: string; disclosures: string; image: Buffer | null; imageType: ImageType | null }>(tx,
      "SELECT id, number, body, disclosures, image, image_type FROM versions WHERE asset_id = $1 ORDER BY number DESC LIMIT 1", [assetId]);
    if (last.id !== expectedVersionId) throw new AppError("stale", `Version ${last.number} has arrived since you opened this page. Reload to edit it.`);
    if (asset.status !== "in_review" && asset.status !== "needs_rereview") throw new AppError("wrong_status", "This ad isn't being reviewed any more. Reload to see it.");
    if (input.body === last.body && input.disclosures === last.disclosures) throw new AppError("invalid", "Nothing has changed yet.");
    await tx.query("UPDATE assets SET updated_at = now() WHERE id = $1", [assetId]);
    const image = last.image && last.imageType ? { data: last.image, type: last.imageType } : undefined;
    return addVersion(tx, asset, last.number + 1, { ...input, image }, actor, "edited");
  });
  defer(() => finishChecks(versionId));
  return { versionId };
}

/** Closes an ad that is no longer needed. Allowed from any status except withdrawn. */
export async function withdrawAsset(assetId: number, actor: Actor): Promise<void> {
  assertCan(actor, "asset.withdraw");
  await transaction(async (tx) => {
    const asset = await lockForSubmitter(tx, assetId, actor);
    if (asset.status === "withdrawn") throw new AppError("wrong_status", "This ad was already withdrawn.");
    await tx.query("UPDATE assets SET status = 'withdrawn', updated_at = now() WHERE id = $1", [assetId]);
    await logEvent(tx, { actor, assetId, type: "withdrawn" });
  });
}

/** Replaces asset_rates for an ad with the rates whose percentages appear in its text. */
export async function linkRates(tx: Db, assetId: number, text: string): Promise<void> {
  const [{ product }] = await rows<{ product: Asset["product"] }>(tx, "SELECT product FROM assets WHERE id = $1", [assetId]);
  const ids = matchRates(text, await getRates(product, tx));
  await tx.query("DELETE FROM asset_rates WHERE asset_id = $1", [assetId]);
  await tx.query("INSERT INTO asset_rates (asset_id, rate_id) SELECT $1, unnest($2::text[])", [assetId, ids]);
}
