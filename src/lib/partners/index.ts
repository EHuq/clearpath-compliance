/** Affiliate partners. Owned by D1. Partner pages live at /p/[token]. */
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { assertCan } from "../core/actors";
import { ASSET_SELECT } from "../core/assets";
import { getRule } from "../core/catalogue";
import { db, rows, transaction } from "../core/db";
import { AppError } from "../core/errors";
import { logEvent } from "../core/events";
import type { Actor, Asset } from "../core/types";

export interface Partner { id: number; name: string; contactEmail: string; active: boolean; token: string }

const PARTNER_COLUMNS = "id, name, contact_email, active, access_token AS token";
const newToken = () => randomBytes(32).toString("base64url");
const missing = () => new AppError("not_found", "We couldn't find that partner.");

/** Finds an active partner by link token. Returns null for unknown or inactive, and both show the same "link not valid" page. */
export async function getPartnerByToken(token: string): Promise<Partner | null> {
  if (!/^[\w-]{43,200}$/.test(token)) return null;
  const [partner] = await rows<Partner>(db(), `SELECT ${PARTNER_COLUMNS} FROM partners WHERE access_token = $1 AND active`, [token]);
  return partner ?? null;
}

/** Turns a partner into an actor for the core functions. */
export function partnerActor(partner: Partner): Extract<Actor, { kind: "partner" }> {
  return { kind: "partner", partnerId: partner.id, name: partner.name };
}

/** This partner's ads, those needing changes first. */
export async function partnerAssets(partnerId: number): Promise<Asset[]> {
  return rows<Asset>(db(),
    `${ASSET_SELECT} WHERE a.partner_id = $1
     ORDER BY array_position(ARRAY['changes_requested', 'needs_rereview', 'in_review', 'approved', 'withdrawn'], a.status), a.submitted_at DESC, a.id DESC`, [partnerId]);
}

export interface PartnerFeedback { note: string | null; items: { rule: string; quote: string; explanation: string; fix: string }[] }
/**
 * What a partner may see: the latest request note and accepted findings. Never dismissed findings, reasons, reviewer names or other partners.
 * Findings come from the version that was sent back, so decisions in an unfinished review stay private.
 */
export async function partnerFeedback(assetId: number, partnerId: number): Promise<PartnerFeedback> {
  const [asset] = await rows(db(), "SELECT id FROM assets WHERE id = $1 AND partner_id = $2", [assetId, partnerId]);
  if (!asset) throw new AppError("not_found", "We couldn't find that ad.");
  const [request] = await rows<{ versionId: number; note: string | null }>(db(),
    "SELECT version_id, detail->>'note' AS note FROM events WHERE asset_id = $1 AND type = 'changes_requested' ORDER BY created_at DESC, id DESC LIMIT 1", [assetId]);
  if (!request) return { note: null, items: [] };
  const found = await rows<{ ruleId: string; quote: string; explanation: string; fix: string }>(db(),
    `SELECT rule_id, quote, explanation, suggested_fix AS fix FROM findings WHERE version_id = $1 AND decision = 'accepted'
     ORDER BY array_position(ARRAY['high', 'medium', 'low'], severity), id`, [request.versionId]);
  return { note: request.note || null, items: found.map(({ ruleId, ...item }) => ({ rule: getRule(ruleId).name, ...item })) };
}

export interface RateNotice { label: string; from: string; to: string }
/** The rates that changed since this ad was approved, with the wording to use now, so the partner can fix the live ad without waiting for a review. */
export async function rateNotices(assetId: number, partnerId: number): Promise<RateNotice[]> {
  return rows<RateNotice>(db(),
    `SELECT r.label, e.detail->>'from' AS from, r.display AS to
     FROM events e JOIN assets a ON a.id = e.asset_id JOIN rates r ON r.id = e.detail->>'rateId'
     WHERE a.id = $1 AND a.partner_id = $2 AND a.status = 'needs_rereview' AND e.type = 'rereview_opened' AND e.detail->>'from' <> r.display
       AND e.id > coalesce((SELECT max(id) FROM events WHERE asset_id = a.id AND type = 'approved'), 0)
     ORDER BY e.id`, [assetId, partnerId]);
}

export interface PartnerSummary extends Omit<Partner, "token"> { total: number; waiting: number; changesRequested: number; approved: number; firstPassRate: number | null }
/** Staff list with counts. firstPassRate: share of decided ads approved on version 1, or null if none are decided. */
export async function listPartners(): Promise<PartnerSummary[]> {
  return rows<PartnerSummary>(db(),
    `WITH decided AS (
       SELECT e.asset_id, bool_or(e.type = 'approved' AND v.number = 1) AS first_pass
       FROM events e JOIN versions v ON v.id = e.version_id
       WHERE e.type IN ('approved', 'changes_requested') GROUP BY e.asset_id)
     SELECT p.id, p.name, p.contact_email, p.active,
            count(a.id) AS total,
            count(a.id) FILTER (WHERE a.status IN ('in_review', 'needs_rereview')) AS waiting,
            count(a.id) FILTER (WHERE a.status = 'changes_requested') AS changes_requested,
            count(a.id) FILTER (WHERE a.status = 'approved') AS approved,
            avg(d.first_pass::int)::float8 AS first_pass_rate
     FROM partners p LEFT JOIN assets a ON a.partner_id = p.id LEFT JOIN decided d ON d.asset_id = a.id
     GROUP BY p.id ORDER BY lower(p.name)`);
}

/** Lead only. Returns the path to share. Shown on request, not in the list. */
export async function partnerLink(partnerId: number, actor: Actor): Promise<string> {
  assertCan(actor, "partner.manage");
  const [partner] = await rows<{ token: string }>(db(), "SELECT access_token AS token FROM partners WHERE id = $1", [partnerId]);
  if (!partner) throw missing();
  return `/p/${partner.token}`;
}

const partnerSchema = z.object({
  name: z.string().trim().min(2, "Add the partner's name.").max(100, "Use 100 characters or fewer."),
  contactEmail: z.email("Add a valid email address.").max(200),
});
/** Lead only. Creates a partner with a random 32-byte token. Logs "partner_added". */
export async function addPartner(input: { name: string; contactEmail: string }, actor: Actor): Promise<Partner> {
  assertCan(actor, "partner.manage");
  const { name, contactEmail } = partnerSchema.parse({ name: input.name, contactEmail: input.contactEmail.trim() });
  return transaction(async (tx) => {
    const [partner] = await rows<Partner>(tx,
      `INSERT INTO partners (name, contact_email, access_token)
       SELECT $1, $2, $3 WHERE NOT EXISTS (SELECT 1 FROM partners WHERE lower(name) = lower($1))
       ON CONFLICT (name) DO NOTHING RETURNING ${PARTNER_COLUMNS}`, [name, contactEmail, newToken()]);
    if (!partner) {
      const message = "A partner with this name already exists.";
      throw new AppError("invalid", message, { name: message });
    }
    await logEvent(tx, { actor, type: "partner_added", detail: { partnerId: partner.id, name } });
    return partner;
  });
}

/** Lead only. Replaces the token, so the old link stops working at once. Logs "partner_link_replaced". */
export async function replaceLink(partnerId: number, actor: Actor): Promise<void> {
  assertCan(actor, "partner.manage");
  await transaction(async (tx) => {
    const [partner] = await rows<{ name: string }>(tx, "UPDATE partners SET access_token = $2 WHERE id = $1 RETURNING name", [partnerId, newToken()]);
    if (!partner) throw missing();
    await logEvent(tx, { actor, type: "partner_link_replaced", detail: { partnerId, name: partner.name } });
  });
}
