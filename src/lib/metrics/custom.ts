/**
 * Metrics people build themselves: a measure, a calculation, which ads count and how to group them.
 * Everything here is pure and has no server imports, so the browser can preview a metric while it is being built.
 */
import { CHANNEL_LABEL, formatDay, PRODUCT_LABEL, STATUS_LABEL, torontoDay } from "../core/format";
import type { AssetStatus, Channel, Product } from "../core/types";

/** One row per ad: the "spreadsheet" behind every custom metric and the ads table. */
export interface AdFact {
  id: number;
  ref: string;
  title: string;
  status: AssetStatus;
  product: Product;
  channel: Channel;
  partner: string | null;
  submitter: string;
  reviewer: string;                // assigned to, or else who last decided it, or "Unassigned"
  submittedAt: Date;
  approvedAt: Date | null;         // first approval
  launchDate: string;
  hoursToApproval: number | null;  // first submission to first approval
  hoursWaiting: number | null;     // the part of that time spent waiting on compliance
  waitingHours: number | null;     // in its current status, for open ads only
  versions: number;
  findings: number;                // different problems found, over all versions
  highFindings: number;
  openFindings: number;            // still to decide on the latest version
  decided: number;
  dismissed: number;
  leadDays: number;                // first submission to launch date
  firstTime: number | null;        // 1 when approved on version 1, 0 when later, null when never approved
}

export const OPEN_STATUSES: AssetStatus[] = ["in_review", "changes_requested", "needs_rereview"];

type Unit = "count" | "hours" | "days" | "share";
interface MeasureInfo { label: string; short: string; unit: Unit; value: (ad: AdFact) => number | null; scope: ScopeId }
/** `scope` is which ads people most likely mean when they pick the measure. */
export const MEASURES = {
  ads: { label: "Number of ads", short: "ads", unit: "count", value: () => 1, scope: "submitted" },
  hoursToApproval: { label: "Time to approval", short: "time to approval", unit: "hours", value: (ad) => ad.hoursToApproval, scope: "approved" },
  hoursWaiting: { label: "Time waiting on compliance", short: "time waiting on compliance", unit: "hours", value: (ad) => ad.hoursWaiting, scope: "approved" },
  waitingHours: { label: "Current wait", short: "current wait", unit: "hours", value: (ad) => ad.waitingHours, scope: "open" },
  firstTime: { label: "Share approved first time", short: "approved first time", unit: "share", value: (ad) => ad.firstTime, scope: "approved" },
  versions: { label: "Versions", short: "versions", unit: "count", value: (ad) => ad.versions, scope: "approved" },
  findings: { label: "Findings", short: "findings", unit: "count", value: (ad) => ad.findings, scope: "submitted" },
  highFindings: { label: "High findings", short: "high findings", unit: "count", value: (ad) => ad.highFindings, scope: "submitted" },
  openFindings: { label: "Open findings", short: "open findings", unit: "count", value: (ad) => ad.openFindings, scope: "open" },
  dismissedShare: { label: "Share of findings dismissed", short: "findings dismissed", unit: "share", value: (ad) => (ad.decided ? ad.dismissed / ad.decided : null), scope: "submitted" },
  leadDays: { label: "Days from submission to launch", short: "days from submission to launch", unit: "days", value: (ad) => ad.leadDays, scope: "submitted" },
} satisfies Record<string, MeasureInfo>;
export type MeasureId = keyof typeof MEASURES;
export const MEASURE_IDS = Object.keys(MEASURES) as [MeasureId, ...MeasureId[]];
const measure = (id: MeasureId): MeasureInfo => MEASURES[id];

/** Counts and shares have only one sensible calculation, so the choice is offered for the rest. */
export const hasCalculation = (id: MeasureId) => id !== "ads" && measure(id).unit !== "share";
export const CALCULATIONS = { median: "Median", average: "Average", total: "Total", lowest: "Lowest", highest: "Highest" } as const;
/** Time is longest, not highest. */
export const calculationLabels = (id: MeasureId): Record<CalculationId, string> => (measure(id).unit === "hours" ? { ...CALCULATIONS, lowest: "Shortest", highest: "Longest" } : CALCULATIONS);
export type CalculationId = keyof typeof CALCULATIONS;
export const CALCULATION_IDS = Object.keys(CALCULATIONS) as [CalculationId, ...CalculationId[]];

export const SCOPES = { submitted: "Submitted in the period", approved: "First approved in the period", open: "Open right now", all: "All ads, any date" } as const;
export type ScopeId = keyof typeof SCOPES;
export const SCOPE_IDS = Object.keys(SCOPES) as [ScopeId, ...ScopeId[]];
export function inScope(ad: AdFact, scope: ScopeId, since: number): boolean {
  if (scope === "submitted") return ad.submittedAt.getTime() >= since;
  if (scope === "approved") return ad.approvedAt !== null && ad.approvedAt.getTime() >= since;
  return scope === "all" || OPEN_STATUSES.includes(ad.status);
}

/** The Monday of a calendar day, both as YYYY-MM-DD. */
export function monday(day: string): string {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}
const OWN_TEAM = "ClearPath";
export const sourceName = (ad: AdFact) => ad.partner ?? OWN_TEAM;
const week = (at: Date | null) => (at ? monday(torontoDay(at)) : null);
const weekLabel = (day: string) => `Week of ${formatDay(day).replace(/, \d+$/, "")}`;
const monthText = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", year: "numeric" });
const monthLabel = (month: string) => monthText.format(new Date(`${month}-01`));

/** `key` is null when an ad belongs to no group, such as the approval week of an ad never approved. */
interface GroupInfo { label: string; by: string; key: (ad: AdFact) => string | null; text?: (key: string) => string; dates?: boolean }
export const GROUPS = {
  status: { label: "Status", by: "by status", key: (ad) => ad.status, text: (key) => STATUS_LABEL[key as AssetStatus] },
  product: { label: "Product", by: "by product", key: (ad) => ad.product, text: (key) => PRODUCT_LABEL[key as Product] },
  channel: { label: "Channel", by: "by channel", key: (ad) => ad.channel, text: (key) => CHANNEL_LABEL[key as Channel] },
  source: { label: "ClearPath or partner", by: "by source", key: sourceName },
  reviewer: { label: "Reviewer", by: "by reviewer", key: (ad) => ad.reviewer },
  submitter: { label: "Submitter", by: "by submitter", key: (ad) => ad.submitter },
  submittedWeek: { label: "Week submitted", by: "by week submitted", key: (ad) => week(ad.submittedAt), text: weekLabel, dates: true },
  approvedWeek: { label: "Week approved", by: "by week approved", key: (ad) => week(ad.approvedAt), text: weekLabel, dates: true },
  submittedMonth: { label: "Month submitted", by: "by month submitted", key: (ad) => torontoDay(ad.submittedAt).slice(0, 7), text: monthLabel, dates: true },
  launchMonth: { label: "Launch month", by: "by launch month", key: (ad) => ad.launchDate.slice(0, 7), text: monthLabel, dates: true },
} satisfies Record<string, GroupInfo>;
export type GroupId = keyof typeof GROUPS;
export const GROUP_IDS = Object.keys(GROUPS) as [GroupId, ...GroupId[]];
export const isDateGroup = (id: GroupId) => Boolean((GROUPS[id] as GroupInfo).dates);
export const ORDERS = { high: "Highest first", low: "Lowest first", name: "By name" } as const;
export type OrderId = keyof typeof ORDERS;

/** Used for the whole dashboard and for one metric. `source` is "internal", "affiliate" or "partner:Name". */
export interface Where { status?: AssetStatus; product?: Product; channel?: Channel; source?: string; reviewer?: string }
export const partnerSource = (name: string) => `partner:${name}`;
export function matches(ad: AdFact, where: Where): boolean {
  return (!where.status || ad.status === where.status)
    && (!where.product || ad.product === where.product)
    && (!where.channel || ad.channel === where.channel)
    && (!where.source || (where.source === "internal" ? ad.partner === null : where.source === "affiliate" ? ad.partner !== null : ad.partner !== null && partnerSource(ad.partner) === where.source))
    && (!where.reviewer || ad.reviewer === where.reviewer);
}
export const sourceLabel = (source: string) => (source === "internal" ? "ClearPath's own" : source === "affiliate" ? "All partners" : source.replace(/^partner:/, ""));

/** Measures that can be compared with a number, such as "Versions is at least 3". */
export const LIMIT_MEASURES = ["versions", "findings", "highFindings", "openFindings", "leadDays"] as const satisfies readonly MeasureId[];
export interface Limit { of: (typeof LIMIT_MEASURES)[number]; is: "least" | "most"; value: number }
export const LIMIT_WORDS = { least: "at least", most: "at most" } as const;

export interface CustomMetric {
  id: string;
  /** Empty means the name is written from the choices. */
  name: string;
  measure: MeasureId;
  calculation: CalculationId;
  scope: ScopeId;
  group: GroupId | null;
  order: OrderId;
  where: Where;
  limit: Limit | null;
}

export interface MetricResult { value: number | null; ads: number; groups: { key: string; label: string; value: number | null; ads: number }[] }

/** Works out a metric. A calculation over no values is null and shows as "Not enough data", never 0. */
export function computeCustom(metric: CustomMetric, ads: AdFact[], since: number): MetricResult {
  const { limit } = metric;
  const counted = ads.filter((ad) => {
    if (!inScope(ad, metric.scope, since) || !matches(ad, metric.where)) return false;
    if (!limit) return true;
    const value = measure(limit.of).value(ad);
    return value !== null && (limit.is === "least" ? value >= limit.value : value <= limit.value);
  });
  const groups: MetricResult["groups"] = [];
  if (metric.group) {
    const { key: keyOf, text } = GROUPS[metric.group] as GroupInfo;
    const members = new Map<string, AdFact[]>();
    for (const ad of counted) {
      const key = keyOf(ad);
      if (key !== null) members.set(key, [...(members.get(key) ?? []), ad]);
    }
    for (const [key, own] of members) groups.push({ key, label: text ? text(key) : key, value: calculate(metric, own), ads: own.length });
    const byName = isDateGroup(metric.group) ? (a: { key: string }, b: { key: string }) => a.key.localeCompare(b.key) : (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label);
    // Dates always read in order. Groups without a value go last either way.
    if (metric.order === "name" || isDateGroup(metric.group)) groups.sort(byName);
    else groups.sort((a, b) => Number(a.value === null) - Number(b.value === null) || (metric.order === "high" ? 1 : -1) * ((b.value ?? 0) - (a.value ?? 0)) || byName(a, b));
  }
  return { value: calculate(metric, counted), ads: counted.length, groups };
}

function calculate(metric: CustomMetric, ads: AdFact[]): number | null {
  if (metric.measure === "ads") return ads.length;
  if (metric.measure === "dismissedShare") {
    // Over all findings, so an ad with one finding does not weigh as much as an ad with ten.
    const decided = ads.reduce((sum, ad) => sum + ad.decided, 0);
    return decided ? ads.reduce((sum, ad) => sum + ad.dismissed, 0) / decided : null;
  }
  const values = ads.map(measure(metric.measure).value).filter((value) => value !== null);
  if (values.length === 0) return null;
  const total = values.reduce((sum, value) => sum + value, 0);
  switch (hasCalculation(metric.measure) ? metric.calculation : "average") {
    case "median": return median(values);
    case "average": return total / values.length;
    case "total": return total;
    case "lowest": return values.reduce((a, b) => Math.min(a, b));
    case "highest": return values.reduce((a, b) => Math.max(a, b));
  }
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export const NONE = "Not enough data";
const oneDecimal = (value: number) => String(Math.round(value * 10) / 10);
export const percent = (share: number) => `${Math.round(share * 100)}%`;
export const duration = (hours: number | null) => (hours === null ? NONE : hours < 48 ? `${oneDecimal(hours)} hours` : `${oneDecimal(hours / 24)} days`);
export function formatValue(id: MeasureId, value: number | null): string {
  if (value === null) return NONE;
  const { unit } = measure(id);
  return unit === "share" ? percent(value) : unit === "hours" ? duration(value) : unit === "days" ? `${oneDecimal(value)} days` : oneDecimal(value);
}

/** The metric's own name, or one written from its choices: "Median time to approval by channel". */
export function metricName(metric: CustomMetric): string {
  if (metric.name) return metric.name;
  const { short } = measure(metric.measure);
  const what = metric.measure === "ads" && metric.scope === "open" ? "open ads"
    : metric.measure === "ads" && metric.scope === "approved" ? "approved ads"
    : hasCalculation(metric.measure) ? `${calculationLabels(metric.measure)[metric.calculation].toLowerCase()} ${short}` : short;
  const name = metric.group ? `${what} ${GROUPS[metric.group].by}` : what;
  return name[0].toUpperCase() + name.slice(1);
}

/** Which ads a metric counts, in words, so nobody has to open it to know. */
export function metricNote(metric: CustomMetric, days: number): string {
  const { status, product, channel, source, reviewer } = metric.where;
  const ads = { submitted: `Ads submitted in the last ${days} days`, approved: `Ads first approved in the last ${days} days`, open: "Ads open right now", all: "All ads, any date" }[metric.scope];
  const only = [
    status && STATUS_LABEL[status], product && PRODUCT_LABEL[product], channel && CHANNEL_LABEL[channel], source && sourceLabel(source), reviewer,
    metric.limit && `${LIMIT_WORDS[metric.limit.is]} ${metric.limit.value} ${measure(metric.limit.of).short}`,
  ].filter(Boolean);
  return only.length ? `${ads}. Only: ${only.join(", ")}` : ads;
}

// The ads table

export const COLUMNS = {
  status: { label: "Status", value: (ad: AdFact) => STATUS_LABEL[ad.status] },
  product: { label: "Product", value: (ad: AdFact) => PRODUCT_LABEL[ad.product] },
  channel: { label: "Channel", value: (ad: AdFact) => CHANNEL_LABEL[ad.channel] },
  source: { label: "Source", value: sourceName },
  reviewer: { label: "Reviewer", value: (ad: AdFact) => ad.reviewer },
  submitter: { label: "Submitted by", value: (ad: AdFact) => ad.submitter },
  submittedAt: { label: "Submitted", value: (ad: AdFact) => torontoDay(ad.submittedAt), date: true },
  approvedAt: { label: "First approved", value: (ad: AdFact) => ad.approvedAt && torontoDay(ad.approvedAt), date: true },
  launchDate: { label: "Launch", value: (ad: AdFact) => ad.launchDate, date: true },
  waitingHours: { label: "Current wait", measure: "waitingHours", value: (ad: AdFact) => ad.waitingHours },
  hoursToApproval: { label: "Time to approval", measure: "hoursToApproval", value: (ad: AdFact) => ad.hoursToApproval },
  hoursWaiting: { label: "Waiting on compliance", measure: "hoursWaiting", value: (ad: AdFact) => ad.hoursWaiting },
  leadDays: { label: "Submission to launch", measure: "leadDays", value: (ad: AdFact) => ad.leadDays },
  versions: { label: "Versions", measure: "versions", value: (ad: AdFact) => ad.versions },
  findings: { label: "Findings", measure: "findings", value: (ad: AdFact) => ad.findings },
  highFindings: { label: "High findings", measure: "highFindings", value: (ad: AdFact) => ad.highFindings },
  openFindings: { label: "Open findings", measure: "openFindings", value: (ad: AdFact) => ad.openFindings },
} satisfies Record<string, { label: string; value: (ad: AdFact) => string | number | null; measure?: MeasureId; date?: boolean }>;
export type ColumnId = keyof typeof COLUMNS;
export const COLUMN_IDS = Object.keys(COLUMNS) as [ColumnId, ...ColumnId[]];
export type SortKey = ColumnId | "title";
export interface TableView { show: ScopeId; columns: ColumnId[]; sort: SortKey; down: boolean }

/** Sorts by any values. Empty ones stay last in both directions, as they do in a spreadsheet. */
export function sortBy<T>(items: T[], value: (item: T) => string | number | null, down: boolean): T[] {
  return items.map((item) => [item, value(item)] as const).sort(([, a], [, b]) => {
    if (a === null || b === null) return Number(a === null) - Number(b === null);
    return (down ? -1 : 1) * (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b)));
  }).map(([item]) => item);
}

/** The table as CSV. Text that a spreadsheet would run as a formula is quoted with an apostrophe. */
export function adsCsv(ads: AdFact[], columns: ColumnId[]): string {
  const cell = (value: string | number | null) => {
    const text = typeof value === "number" ? String(Math.round(value * 100) / 100) : (value ?? "").replace(/^[=+\-@\t\r]/, "'$&");
    return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const inHours = (id: ColumnId) => { const { measure: of } = COLUMNS[id] as { label: string; measure?: MeasureId }; return of !== undefined && measure(of).unit === "hours"; };
  return [
    ["Ref", "Title", ...columns.map((id) => COLUMNS[id].label + (inHours(id) ? " (hours)" : ""))],
    ...ads.map((ad) => [ad.ref, ad.title, ...columns.map((id) => COLUMNS[id].value(ad))]),
  ].map((line) => line.map(cell).join(",")).join("\r\n");
}

