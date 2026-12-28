/** Dashboard numbers, all worked out from `events`. Owned by E2. */
import { db, rows } from "../core/db";
import { daysBetween, torontoDay } from "../core/format";

export interface Metrics {
  decided: number;                     // ads first approved in the period
  medianHoursToApproval: number | null; // first submission to first approval
  medianHoursWaiting: number | null;    // the part of that time spent waiting on compliance, not the submitter
  medianRounds: number | null;          // versions needed for first approval
  firstPassRate: number | null;         // share approved on version 1
  backlog: { status: string; count: number; oldestDays: number }[]; // now, not the period
  weekly: { weekStart: string; submitted: number; approved: number }[]; // Mondays, empty weeks as 0
  topRules: { ruleId: string; count: number; dismissedRate: number }[]; // top 5; a high dismissed rate marks a noisy rule
}

export interface MetricEvent { assetId: number; type: string; createdAt: Date; findingId: number | null; ruleId: string | null }

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const TOP_RULES = 5;

/** The status an ad is in after each event. Other events do not move it. */
const STATUS_AFTER: Record<string, string> = {
  submitted: "in_review", revised: "in_review", changes_requested: "changes_requested",
  approved: "approved", rereview_opened: "needs_rereview", withdrawn: "withdrawn",
};
const BACKLOG = ["in_review", "needs_rereview", "changes_requested"];

/** `days` is 30 or 90. A median of no values is null and shows as "Not enough data", never 0. */
export async function getMetrics(days: 30 | 90): Promise<Metrics> {
  const events = await rows<MetricEvent>(db(),
    `SELECT asset_id, type, created_at, (detail->>'findingId')::bigint AS finding_id, detail->>'ruleId' AS rule_id
     FROM events WHERE asset_id IS NOT NULL ORDER BY created_at, id`);
  return computeMetrics(events, days, new Date());
}

/** Pure: every dashboard number from ordered events. Tested directly. */
export function computeMetrics(events: MetricEvent[], days: number, now: Date): Metrics {
  const since = now.getTime() - days * DAY;
  const inPeriod = (at: Date) => at.getTime() >= since && at <= now;

  const byAsset = new Map<number, MetricEvent[]>();
  for (const event of events) byAsset.set(event.assetId, [...(byAsset.get(event.assetId) ?? []), event]);

  const approvals: { at: Date; hours: number; waiting: number; rounds: number }[] = [];
  const open = new Map(BACKLOG.map((status) => [status, [] as number[]]));
  for (const history of byAsset.values()) {
    const first = history.findIndex((event) => event.type === "approved");
    if (first >= 0 && inPeriod(history[first].createdAt)) {
      const until = history.slice(0, first + 1);
      const at = history[first].createdAt;
      approvals.push({
        at,
        hours: (at.getTime() - history[0].createdAt.getTime()) / HOUR,
        waiting: hoursWaitingOnCompliance(until),
        rounds: until.filter((event) => event.type === "submitted" || event.type === "revised").length,
      });
    }
    const moved = history.findLast((event) => event.type in STATUS_AFTER);
    if (moved) open.get(STATUS_AFTER[moved.type])?.push(Math.floor((now.getTime() - moved.createdAt.getTime()) / DAY));
  }

  const submitted = events.filter((event) => event.type === "submitted" && inPeriod(event.createdAt));
  return {
    decided: approvals.length,
    medianHoursToApproval: median(approvals.map((approval) => approval.hours)),
    medianHoursWaiting: median(approvals.map((approval) => approval.waiting)),
    medianRounds: median(approvals.map((approval) => approval.rounds)),
    firstPassRate: approvals.length ? approvals.filter((approval) => approval.rounds === 1).length / approvals.length : null,
    backlog: [...open].map(([status, ages]) => ({ status, count: ages.length, oldestDays: Math.max(0, ...ages) })),
    weekly: byWeek(submitted.map((event) => event.createdAt), approvals.map((approval) => approval.at), new Date(since), now),
    topRules: topRules(events.filter((event) => inPeriod(event.createdAt))),
  };
}

/** Pure: adds up the time an ad spent in in_review, from its ordered events. Tested directly. */
export function hoursWaitingOnCompliance(events: { type: string; createdAt: Date }[]): number {
  let total = 0;
  let since: number | null = null;
  for (const { type, createdAt } of events) {
    const status = STATUS_AFTER[type];
    if (!status) continue;
    if (since !== null) total += createdAt.getTime() - since;
    since = status === "in_review" ? createdAt.getTime() : null;
  }
  return total / HOUR;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** The Monday of a Toronto calendar day, both as YYYY-MM-DD. */
function monday(day: string): string {
  const date = new Date(day);
  return addDays(day, -((date.getUTCDay() + 6) % 7));
}
function addDays(day: string, count: number): string {
  return new Date(Date.parse(day) + count * DAY).toISOString().slice(0, 10);
}

function byWeek(submitted: Date[], approved: Date[], from: Date, to: Date): Metrics["weekly"] {
  const start = monday(torontoDay(from));
  const weeks = daysBetween(start, monday(torontoDay(to))) / 7 + 1;
  const weekly = Array.from({ length: weeks }, (_, index) => ({ weekStart: addDays(start, index * 7), submitted: 0, approved: 0 }));
  const weekOf = (at: Date) => weekly[Math.floor(daysBetween(start, torontoDay(at)) / 7)];
  for (const at of submitted) weekOf(at).submitted += 1;
  for (const at of approved) weekOf(at).approved += 1;
  return weekly;
}

/** Counts findings by their latest decision, so a finding decided twice counts once and a reopened one not at all. */
function topRules(events: MetricEvent[]): Metrics["topRules"] {
  const latest = new Map<number, MetricEvent>();
  for (const event of events) if (event.findingId !== null && event.ruleId && event.type.startsWith("finding_")) latest.set(event.findingId, event);
  const rules = new Map<string, { count: number; dismissed: number }>();
  for (const { ruleId, type } of latest.values()) {
    if (type === "finding_reopened") continue;
    const rule = rules.get(ruleId!) ?? { count: 0, dismissed: 0 };
    rules.set(ruleId!, { count: rule.count + 1, dismissed: rule.dismissed + (type === "finding_dismissed" ? 1 : 0) });
  }
  return [...rules].map(([ruleId, { count, dismissed }]) => ({ ruleId, count, dismissedRate: dismissed / count }))
    .sort((a, b) => b.count - a.count || a.ruleId.localeCompare(b.ruleId)).slice(0, TOP_RULES);
}
