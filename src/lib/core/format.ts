/** Labels and dates, so every page says the same thing. Owned by F1. */
import type { AssetStatus, Channel, Product, Severity } from "./types";

export const PRODUCT_LABEL: Record<Product, string> = { personal_loan: "Personal loan", credit_card: "Credit card", mortgage_prequal: "Mortgage prequalification" };
export const CHANNEL_LABEL: Record<Channel, string> = {
  web: "Website", email: "Email", sms: "Text message", social: "Social", search: "Search ad", display: "Display ad", direct_mail: "Direct mail", affiliate_page: "Affiliate page",
};
export const STATUS_LABEL: Record<AssetStatus, string> = {
  in_review: "In review", changes_requested: "Changes requested", approved: "Approved", needs_rereview: "Re-review needed", withdrawn: "Withdrawn",
};
export const SEVERITY_LABEL: Record<Severity, string> = { high: "High", medium: "Medium", low: "Low" };

const ZONE = "America/Toronto";
const dayParts = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const dayText = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
const timeText = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** The calendar day in Toronto, as YYYY-MM-DD. */
export function torontoDay(at: Date = new Date()): string {
  return dayParts.format(at);
}
/** Whole days from one YYYY-MM-DD to another. Negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}
/** "Jan 5, 2027" from YYYY-MM-DD. */
export function formatDay(day: string): string {
  return dayText.format(new Date(day));
}
/** "Dec 28, 1:04 PM", Toronto time. */
export function formatTime(at: Date): string {
  return timeText.format(at);
}
