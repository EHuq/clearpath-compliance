/** The rates library and re-review. Owned by E1. */
import type { Actor, Asset, Rate } from "../core/types";

/** Rates for one product, or all. F1 ships a working version because checks need it. */
export async function getRates(product?: Rate["product"]): Promise<Rate[]> { throw new Error("F1, then E1"); }

export interface RateImpact { live: Asset[]; inReview: Asset[]; partners: { name: string; count: number }[] }
/** Ads that quote this rate, shown before the change is confirmed. live: approved. inReview: in_review and changes_requested. */
export async function rateImpact(rateId: string): Promise<RateImpact> { throw new Error("E1"); }

/**
 * Changes a rate and reopens the ads it affects. Lead only. One transaction:
 * 1. Lock the rate. Reject a change to the same values.
 * 2. Update it and log rate_changed.
 * 3. For each approved ad linked to it: set needs_rereview and queued_at, and log rereview_opened.
 * 4. For the latest version of those and of in_review ads: run runRules again and save new findings.
 *    The outdated rate then shows as rate-not-in-library, with the new rate as the fix. No AI calls.
 */
export async function changeRate(rateId: string, change: { percents: number[]; display: string }, actor: Actor): Promise<{ reopened: number }> { throw new Error("E1"); }
