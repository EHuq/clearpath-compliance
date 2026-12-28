/** Reading and exporting the audit trail. Owned by D2. Writing is core/events.ts. */
import type { AuditEvent, EventType } from "../core/types";

export interface AuditFilter { assetId?: number; type?: EventType; actor?: string; from?: string; to?: string }

/** Newest first, 50 a page, using the last id as a cursor so new events do not shift pages. Dates are Toronto calendar days, both ends included. */
export async function listEvents(filter: AuditFilter, before?: number): Promise<{ events: AuditEvent[]; next: number | null }> { return { events: [], next: null }; }

/** One plain sentence, e.g. "Dismissed a high finding (Approval claim): evidence on file". Handles unknown types without failing. */
export function describeEvent(event: AuditEvent): string { throw new Error("D2"); }

/**
 * GET /api/export. The whole filtered log as CSV, oldest first, up to 10,000 rows. Refuses a larger export and asks for a date range.
 * Columns: time (ISO, UTC), ad, title, version, person, role, action, description, reason, quote.
 */
export async function exportEvents(filter: AuditFilter): Promise<string> { throw new Error("D2"); }

/** Quotes a CSV cell and prefixes = + - @ and tab with an apostrophe, so a spreadsheet never runs ad text as a formula. */
export function csvCell(value: unknown): string { throw new Error("D2"); }
