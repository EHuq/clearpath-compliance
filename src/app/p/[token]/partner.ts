import { notFound } from "next/navigation";
import type { AssetStatus } from "@/lib/core/types";
import { getPartnerByToken, type Partner } from "@/lib/partners";

/** The partner behind the link, or the "link not valid" page. */
export async function requirePartner(token: string): Promise<Partner> {
  return (await getPartnerByToken(token)) ?? notFound();
}

/** What each status means for a partner. */
export const NEXT_STEP: Record<AssetStatus, string> = {
  in_review: "ClearPath is reviewing this ad. Please don't publish it yet.",
  changes_requested: "Make the changes below and send a new version.",
  approved: "You can publish this version exactly as written.",
  needs_rereview: "A rate in this ad has changed, so ClearPath is checking it again. You can send an updated version now.",
  withdrawn: "This ad was withdrawn. Please don't publish it.",
};
