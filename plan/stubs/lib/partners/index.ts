/** Affiliate partners. Owned by D1. Partner pages live at /p/[token]. */
import type { Actor, Asset } from "../core/types";

export interface Partner { id: number; name: string; contactEmail: string; active: boolean; token: string }

/** Finds an active partner by link token. Returns null for unknown or inactive, and both show the same "link not valid" page. */
export async function getPartnerByToken(token: string): Promise<Partner | null> { throw new Error("D1"); }

/** Turns a partner into an actor for the core functions. */
export function partnerActor(partner: Partner): Extract<Actor, { kind: "partner" }> { throw new Error("D1"); }

/** This partner's ads, those needing changes first. */
export async function partnerAssets(partnerId: number): Promise<Asset[]> { throw new Error("D1"); }

export interface PartnerFeedback { note: string | null; items: { rule: string; quote: string; explanation: string; fix: string }[] }
/** What a partner may see: the latest request note and accepted findings. Never dismissed findings, reasons, reviewer names or other partners. */
export async function partnerFeedback(assetId: number, partnerId: number): Promise<PartnerFeedback> { throw new Error("D1"); }

export interface PartnerSummary extends Omit<Partner, "token"> { total: number; waiting: number; changesRequested: number; approved: number; firstPassRate: number | null }
/** Staff list with counts. firstPassRate: share of decided ads approved on version 1, or null if none are decided. */
export async function listPartners(): Promise<PartnerSummary[]> { throw new Error("D1"); }

/** Lead only. Returns the path to share. Shown on request, not in the list. */
export async function partnerLink(partnerId: number, actor: Actor): Promise<string> { throw new Error("D1"); }
/** Lead only. Creates a partner with a random 32-byte token. Logs "partner_added". */
export async function addPartner(input: { name: string; contactEmail: string }, actor: Actor): Promise<Partner> { throw new Error("D1"); }
/** Lead only. Replaces the token, so the old link stops working at once. Logs "partner_link_replaced". */
export async function replaceLink(partnerId: number, actor: Actor): Promise<void> { throw new Error("D1"); }
