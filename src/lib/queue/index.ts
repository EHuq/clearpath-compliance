/** Queue order and the asset register. Owned by B2. */
import { assertCan, can, STAFF } from "../core/actors";
import { ASSET_SELECT, parseRef } from "../core/assets";
import { effectiveCheckStatus } from "../core/checks";
import { db, rows, transaction } from "../core/db";
import { AppError } from "../core/errors";
import { logEvent } from "../core/events";
import { daysBetween, torontoDay } from "../core/format";
import {
  ASSET_STATUSES, CHANNELS, PRODUCTS,
  type Actor, type Asset, type AssetStatus, type Channel, type CheckStatus, type Product, type Severity,
} from "../core/types";

export interface QueueItem extends Asset {
  versionNumber: number;
  checkStatus: CheckStatus;
  openFindings: Record<Severity, number>;
  priority: Priority;
}
export interface Priority { score: number; level: "urgent" | "high" | "normal"; reasons: string[] }

/**
 * Pure and explainable. Adds points and one short reason for each:
 *   +80 live ad needs re-review        "Live ad with an outdated rate". Its launch date has passed, so that adds nothing.
 *   +40 launch today, tomorrow or past "Launches tomorrow"   | +25 within 3 days | +10 within 7 days
 *   +25 any open high finding          "2 high findings"     | +10 any open medium finding
 *   +10 mortgage product, +10 affiliate source
 *   +3 per full day waiting, up to +15 "Waiting 4 days"
 * urgent from 70, high from 40. `today` is a Toronto calendar date passed in by the caller.
 */
export function prioritise(item: Omit<QueueItem, "priority">, today: string): Priority {
  let score = 0;
  const reasons: string[] = [];
  const add = (points: number, reason: string) => { score += points; reasons.push(reason); };

  if (item.status === "needs_rereview") add(80, "Live ad with an outdated rate");

  const daysLeft = daysBetween(today, item.launchDate);
  if (daysLeft < 0) { if (item.status !== "needs_rereview") add(40, "Launch date passed"); }
  else if (daysLeft === 0) add(40, "Launches today");
  else if (daysLeft === 1) add(40, "Launches tomorrow");
  else if (daysLeft <= 7) add(daysLeft <= 3 ? 25 : 10, `Launches in ${daysLeft} days`);

  const { high, medium } = item.openFindings;
  if (high > 0) add(25, `${high} high ${high === 1 ? "finding" : "findings"}`);
  if (medium > 0) add(10, `${medium} medium ${medium === 1 ? "finding" : "findings"}`);
  if (item.product === "mortgage_prequal") add(10, "Mortgage");
  if (item.source === "affiliate") add(10, "Affiliate");

  const waited = daysBetween(torontoDay(item.queuedAt), today);
  if (waited > 0) add(Math.min(waited * 3, 15), `Waiting ${waited} ${waited === 1 ? "day" : "days"}`);

  return { score, level: score >= 70 ? "urgent" : score >= 40 ? "high" : "normal", reasons };
}

/** New or revised ads with nothing left to decide, so a reviewer can read and approve them in one sitting. A person still approves each one. */
export function quickToClear(item: Pick<QueueItem, "status" | "checkStatus" | "openFindings">): boolean {
  return item.status === "in_review" && item.checkStatus !== "pending" && Object.values(item.openFindings).every((count) => count === 0);
}

const WAITING: AssetStatus[] = ["in_review", "needs_rereview"];
type QueueRow = Asset & { versionNumber: number; checkStatus: CheckStatus; checkStartedAt: Date; high: number; medium: number; low: number };

/** Ads waiting on compliance (in_review, needs_rereview), highest score first, then earliest launch, then oldest. assignedTo: null means unassigned. */
export async function getQueue(filter: { assignedTo?: string | null } = {}): Promise<QueueItem[]> {
  const found = await rows<QueueRow>(db(),
    `SELECT q.*, v.number AS version_number, v.check_status, v.check_started_at, f.high, f.medium, f.low
     FROM (${ASSET_SELECT} WHERE a.status = ANY($1)) q
     JOIN LATERAL (SELECT id, number, check_status, check_started_at FROM versions WHERE asset_id = q.id ORDER BY number DESC LIMIT 1) v ON true
     CROSS JOIN LATERAL (
       SELECT count(*) FILTER (WHERE severity = 'high') AS high, count(*) FILTER (WHERE severity = 'medium') AS medium,
              count(*) FILTER (WHERE severity = 'low') AS low
       FROM findings WHERE version_id = v.id AND decision = 'open') f
     WHERE $2 OR q.assigned_to IS NOT DISTINCT FROM $3`,
    [WAITING, filter.assignedTo === undefined, filter.assignedTo ?? null]);
  const now = new Date();
  const today = torontoDay(now);
  return found.map(({ checkStatus, checkStartedAt, high, medium, low, ...asset }) => {
    const item = { ...asset, checkStatus: effectiveCheckStatus({ checkStatus, checkStartedAt }, now), openFindings: { high, medium, low } };
    return { ...item, priority: prioritise(item, today) };
  }).sort((a, b) => b.priority.score - a.priority.score || a.launchDate.localeCompare(b.launchDate) || a.queuedAt.getTime() - b.queuedAt.getTime() || a.id - b.id);
}

/** The ref to open after finishing `currentId`: the reviewer's own ads first, then unassigned. Null when neither is left. C1 uses it. */
export async function nextInQueue(staffId: string, currentId: number): Promise<string | null> {
  const others = (await getQueue()).filter(({ id }) => id !== currentId);
  const next = others.find(({ assignedTo }) => assignedTo === staffId) ?? others.find(({ assignedTo }) => assignedTo === null);
  return next?.ref ?? null;
}

/** The marketing team's own ads that are still moving: those the submitter can act on first (changes requested, or a rate changed), then by launch date. Affiliate ads are left out, because marketers cannot revise them. */
export async function marketerAds(): Promise<Asset[]> {
  return rows<Asset>(db(),
    `${ASSET_SELECT} WHERE a.partner_id IS NULL AND a.status IN ('changes_requested', 'in_review', 'needs_rereview')
     ORDER BY a.status = 'in_review', a.launch_date, a.id`);
}

export interface RegisterFilter { q?: string; status?: AssetStatus; product?: Product; channel?: Channel; partnerId?: number; page?: number }
const PAGE_SIZE = 25;
const known = <T extends string>(values: readonly T[], value: T | undefined) => (value && values.includes(value) ? value : null);

/** Every ad, newest first, 25 a page. `q` matches the title, submitter or an exact ref. Unknown filter values are ignored. */
export async function listAssets(filter: RegisterFilter): Promise<{ items: Asset[]; total: number; page: number; pages: number }> {
  const q = filter.q?.trim() ?? "";
  const where = `
    WHERE ($1::text IS NULL OR a.title ILIKE $1 OR a.submitter_name ILIKE $1 OR a.id = $2::bigint)
      AND ($3::text IS NULL OR a.status = $3) AND ($4::text IS NULL OR a.product = $4)
      AND ($5::text IS NULL OR a.channel = $5) AND ($6::bigint IS NULL OR a.partner_id = $6)`;
  const params = [
    q ? `%${q.replace(/[\\%_]/g, "\\$&")}%` : null, parseRef(q),
    known(ASSET_STATUSES, filter.status), known(PRODUCTS, filter.product), known(CHANNELS, filter.channel),
    Number.isSafeInteger(filter.partnerId) ? filter.partnerId : null,
  ];
  const [{ total }] = await rows<{ total: number }>(db(), `SELECT count(*) AS total FROM assets a ${where}`, params);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Number.isSafeInteger(filter.page) ? Math.min(Math.max(filter.page!, 1), pages) : 1;
  const items = await rows<Asset>(db(), `${ASSET_SELECT} ${where} ORDER BY a.submitted_at DESC, a.id DESC LIMIT ${PAGE_SIZE} OFFSET $7`, [...params, (page - 1) * PAGE_SIZE]);
  return { items, total, page, pages };
}

/** Assigns an ad waiting on compliance to a reviewer or lead, or clears it with null. Logs "assigned" with the person's name. */
export async function assign(assetId: number, staffId: string | null, actor: Actor): Promise<void> {
  assertCan(actor, "asset.assign");
  const person = staffId === null ? null : STAFF.find(({ id }) => id === staffId);
  if (person === undefined || (person && !can({ kind: "staff", ...person }, "asset.decide"))) throw new AppError("invalid", "Choose a reviewer or lead.");
  await transaction(async (tx) => {
    const [asset] = await rows<{ status: AssetStatus; assignedTo: string | null }>(tx, "SELECT status, assigned_to FROM assets WHERE id = $1 FOR UPDATE", [assetId]);
    if (!asset) throw new AppError("not_found", "We couldn't find that ad.");
    if (!WAITING.includes(asset.status)) throw new AppError("wrong_status", "This ad is no longer waiting on compliance.");
    if (asset.assignedTo === staffId) return;
    await tx.query("UPDATE assets SET assigned_to = $2, updated_at = now() WHERE id = $1", [assetId, staffId]);
    await logEvent(tx, { actor, assetId, type: "assigned", detail: { to: person?.name ?? null } });
  });
}
