/** Reading and exporting the audit trail. Owned by D2. Writing is core/events.ts. */
import { z } from "zod";
import { STAFF } from "../core/actors";
import { assetRef, parseRef } from "../core/assets";
import { getRule } from "../core/catalogue";
import { db, rows } from "../core/db";
import { AppError } from "../core/errors";
import type { AuditEvent, EventType } from "../core/types";

export interface AuditFilter { assetId?: number; type?: EventType; actor?: string; from?: string; to?: string }

const PAGE_SIZE = 50;
export const EXPORT_LIMIT = 10_000;

/** Every action, with the name used in the filter and the export. */
export const EVENT_LABEL: Record<EventType, string> = {
  submitted: "Submitted", revised: "New version", edited: "Edited in review", check_completed: "AI check finished", check_failed: "AI check did not finish",
  assigned: "Assigned", finding_accepted: "Finding accepted", finding_dismissed: "Finding dismissed", finding_reopened: "Finding reopened",
  changes_requested: "Changes requested", approved: "Approved", withdrawn: "Withdrawn",
  rate_changed: "Rate changed", rereview_opened: "Re-review opened", partner_added: "Partner added", partner_link_replaced: "Partner link replaced",
};

/** The filter as typed in the address bar: ad, action, person, from and to. */
export type AuditQuery = Partial<Record<"ad" | "action" | "person" | "from" | "to", string>>;

/** Reads the filter for the page and the export. Refuses a bad value, because ignoring it would show or export too much. */
export function parseAuditQuery(query: AuditQuery): AuditFilter {
  const refuse = (field: string, message: string) => new AppError("invalid", message, { [field]: message });
  const filter: AuditFilter = {};
  const ad = query.ad?.trim();
  if (ad) filter.assetId = parseRef(ad) ?? (() => { throw refuse("ad", "Use an ad number such as CP-1001."); })();
  if (query.action) {
    if (!Object.hasOwn(EVENT_LABEL, query.action)) throw refuse("action", "Choose an action from the list.");
    filter.type = query.action as EventType;
  }
  if (query.person) filter.actor = query.person;
  for (const key of ["from", "to"] as const) {
    if (!query[key]) continue;
    if (!z.iso.date().safeParse(query[key]).success) throw refuse(key, "Use a real date.");
    filter[key] = query[key];
  }
  if (filter.from && filter.to && filter.from > filter.to) throw refuse("to", "The end date is before the start date.");
  return filter;
}

const EVENT_SELECT = `
  SELECT e.id, e.asset_id, a.title AS asset_title, e.version_id, v.number AS version_number,
         e.actor_kind, e.actor_name, e.actor_role, e.type, e.detail, e.created_at
  FROM events e LEFT JOIN assets a ON a.id = e.asset_id LEFT JOIN versions v ON v.id = e.version_id
  WHERE ($1::bigint IS NULL OR e.asset_id = $1)
    AND ($2::text IS NULL OR e.type = $2)
    AND ($3::text IS NULL OR e.actor_name = $3)
    AND ($4::date IS NULL OR e.created_at >= $4::date::timestamp AT TIME ZONE 'America/Toronto')
    AND ($5::date IS NULL OR e.created_at < ($5::date + 1)::timestamp AT TIME ZONE 'America/Toronto')`;
const filterParams = (filter: AuditFilter) => [filter.assetId ?? null, filter.type ?? null, filter.actor ?? null, filter.from ?? null, filter.to ?? null];

type EventRow = AuditEvent & { versionNumber: number | null };
async function readEvents(sql: string, params: unknown[]): Promise<EventRow[]> {
  const found = await rows<Omit<EventRow, "assetRef">>(db(), sql, params);
  return found.map((event) => ({ ...event, assetRef: event.assetId === null ? null : assetRef(event.assetId) }));
}

/** Newest first, 50 a page, using the last id as a cursor so new events do not shift pages. Dates are Toronto calendar days, both ends included. */
export async function listEvents(filter: AuditFilter, before?: number): Promise<{ events: AuditEvent[]; next: number | null }> {
  const found = await readEvents(
    `${EVENT_SELECT} AND ($6::bigint IS NULL OR (e.created_at, e.id) < (SELECT created_at, id FROM events WHERE id = $6))
     ORDER BY e.created_at DESC, e.id DESC LIMIT ${PAGE_SIZE + 1}`, [...filterParams(filter), before ?? null]);
  const events = found.slice(0, PAGE_SIZE);
  return { events, next: found.length > PAGE_SIZE ? events[PAGE_SIZE - 1].id : null };
}

/** Everyone who appears in the trail, for the person filter. */
export async function listActors(): Promise<string[]> {
  return (await rows<{ name: string }>(db(), "SELECT DISTINCT actor_name AS name FROM events ORDER BY name")).map((actor) => actor.name);
}

/** One plain sentence, e.g. "Dismissed a high finding (Approval claim): evidence on file". Handles unknown types without failing. */
export function describeEvent(event: AuditEvent): string {
  const { detail } = event;
  const text = (key: string) => (detail[key] === undefined || detail[key] === null ? "" : String(detail[key]));
  const because = (key: string) => (text(key) ? `: ${text(key)}` : "");
  const version = text("version") ? `version ${text("version")}` : "a version";
  const finding = `a ${text("severity")} finding (${text("ruleId") ? getRule(text("ruleId")).name : "unknown rule"})`.replace("  ", " ");
  const rate = text("rateId") ? `rate ${text("rateId")}` : "a rate";
  const rateChange = `from ${text("from") || "unknown"} to ${text("to") || "unknown"}`;
  switch (event.type) {
    case "submitted": return `Submitted the ad for review${because("changeNote")}`;
    case "revised": return `Sent ${version}${because("changeNote")}`;
    case "edited": return `Edited the ad during review and saved it as ${version}${because("changeNote")}`;
    case "check_completed": {
      const count = Number(detail.findings) || 0;
      return `AI check of ${version} finished with ${count === 0 ? "no added findings" : `${count} added ${count === 1 ? "finding" : "findings"}`}`;
    }
    case "check_failed": return `AI check of ${version} did not finish${because("note")}`;
    case "assigned": return text("to") ? `Assigned the ad to ${STAFF.find((person) => person.id === text("to"))?.name ?? text("to")}` : "Removed the assigned reviewer";
    case "finding_accepted": return `Accepted ${finding}`;
    case "finding_dismissed": return `Dismissed ${finding}${because("reason")}`;
    case "finding_reopened": return `Reopened ${finding}${because("reason")}`;
    case "changes_requested": return `Requested changes to ${version}${because("note")}`;
    case "approved": return `Approved ${version}${detail.ownAd === true ? " of an ad they sent themselves" : ""}${detail.ownEdits === true ? " with their own edits" : ""}${detail.withoutAi === true ? " without the AI check" : ""}${because("note")}`;
    case "withdrawn": return "Withdrew the ad";
    case "rate_changed": return `Changed ${rate} ${rateChange}. Live ads affected: ${text("affected") || "0"}`;
    case "rereview_opened": return `Sent back for review because ${rate} changed ${rateChange}`;
    case "partner_added": return `Added partner ${text("name")}`;
    case "partner_link_replaced": return `Replaced the private link for ${text("name")}`;
    default: return `Recorded "${String(event.type).replaceAll("_", " ")}"`;
  }
}

const COLUMNS = ["time", "ad", "title", "version", "person", "role", "action", "description", "reason", "quote"];
/**
 * GET /api/export. The whole filtered log as CSV, oldest first, up to 10,000 rows. Refuses a larger export and asks for a date range.
 * Columns: time (ISO, UTC), ad, title, version, person, role, action, description, reason, quote.
 */
export async function exportEvents(filter: AuditFilter): Promise<string> {
  const events = await readEvents(`${EVENT_SELECT} ORDER BY e.created_at, e.id LIMIT ${EXPORT_LIMIT + 1}`, filterParams(filter));
  if (events.length > EXPORT_LIMIT) throw new AppError("invalid", "This export is over 10,000 rows. Choose a shorter date range.");
  const lines = events.map((event) => [
    event.createdAt.toISOString(), event.assetRef, event.assetTitle, event.versionNumber, event.actorName, event.actorRole,
    EVENT_LABEL[event.type] ?? event.type, describeEvent(event), event.detail.reason ?? event.detail.note, event.detail.quote,
  ]);
  return [COLUMNS, ...lines].map((line) => line.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** Quotes a CSV cell and prefixes = + - @ and tab with an apostrophe, so a spreadsheet never runs ad text as a formula. */
export function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return `"${/^[=+\-@\t\r]/.test(text) ? "'" : ""}${text.replaceAll('"', '""')}"`;
}
