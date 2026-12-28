/** Queue order and the asset register. Owned by B2. */
import type { Actor, Asset, AssetStatus, Channel, CheckStatus, Product, Severity } from "../core/types";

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
export function prioritise(item: Omit<QueueItem, "priority">, today: string): Priority { throw new Error("B2"); }

/** Ads waiting on compliance (in_review, needs_rereview), highest score first, then earliest launch, then oldest. */
export async function getQueue(filter?: { assignedTo?: string | null }): Promise<QueueItem[]> { throw new Error("B2"); }

/** The ref to open after finishing `currentId`: the reviewer's own ads first, then unassigned. Null when the queue is empty. C1 uses it. */
export async function nextInQueue(staffId: string, currentId: number): Promise<string | null> { throw new Error("B2"); }

export interface RegisterFilter { q?: string; status?: AssetStatus; product?: Product; channel?: Channel; partnerId?: number; page?: number }
/** Every ad, newest first, 25 a page. `q` matches the title, submitter or an exact ref. Unknown filter values are ignored. */
export async function listAssets(filter: RegisterFilter): Promise<{ items: Asset[]; total: number; page: number; pages: number }> { throw new Error("B2"); }

/** Assigns an ad waiting on compliance to a reviewer or lead, or clears it with null. Logs "assigned". */
export async function assign(assetId: number, staffId: string | null, actor: Actor): Promise<void> { throw new Error("B2"); }
