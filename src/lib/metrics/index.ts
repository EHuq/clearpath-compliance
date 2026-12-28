/** Dashboard numbers, all worked out from `events`. Owned by E2. */
import { STAFF } from "../core/actors";
import { ASSET_SELECT } from "../core/assets";
import { db, rows } from "../core/db";
import { daysBetween, torontoDay } from "../core/format";
import type { Asset } from "../core/types";
import { matches, median, monday, OPEN_STATUSES, type AdFact, type Where } from "./custom";

export interface Metrics {
  decided: number;                     // ads first approved in the period
  medianHoursToApproval: number | null; // first submission to first approval
  medianHoursWaiting: number | null;    // the part of that time spent waiting on compliance, not the submitter
  medianRounds: number | null;          // versions needed for first approval
  firstPassRate: number | null;         // share approved on version 1
  backlog: { status: string; count: number; oldestDays: number }[]; // now, not the period
  weekly: { weekStart: string; submitted: number; approved: number }[]; // Mondays, empty weeks as 0
  topRules: { ruleId: string; count: number; dismissedRate: number }[]; // most common first; a high dismissed rate marks a noisy rule
}

export interface MetricEvent { assetId: number; type: string; createdAt: Date; findingId: number | null; ruleId: string | null; actorName?: string }

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The status an ad is in after each event. Other events do not move it. */
const STATUS_AFTER: Record<string, string> = {
  submitted: "in_review", revised: "in_review", changes_requested: "changes_requested",
  approved: "approved", rereview_opened: "needs_rereview", withdrawn: "withdrawn",
};
const BACKLOG = ["in_review", "needs_rereview", "changes_requested"];

export const PERIODS = [7, 30, 90] as const;
export type Period = (typeof PERIODS)[number];

export interface Dashboard {
  metrics: Metrics;
  ads: AdFact[];     // the ads that match the filters, newest first
  since: number;     // when the period starts, in milliseconds
  /** Every partner and reviewer, whatever the filters, so a filter can be changed to any of them. */
  partners: string[];
  reviewers: string[];
}

/** Everything the dashboard shows, for the ads that match `where`. A median of no values is null and shows as "Not enough data", never 0. */
export async function getDashboard(days: Period, where: Where = {}): Promise<Dashboard> {
  const [events, assets] = await Promise.all([
    rows<MetricEvent>(db(),
      `SELECT asset_id, type, created_at, actor_name, (detail->>'findingId')::bigint AS finding_id, detail->>'ruleId' AS rule_id
       FROM events WHERE asset_id IS NOT NULL ORDER BY created_at, id`),
    rows<AssetRow>(db(),
      `SELECT ad.*, v.versions, f.findings, f.high_findings, f.open_findings, f.decided, f.dismissed
       FROM (${ASSET_SELECT}) ad
       CROSS JOIN LATERAL (SELECT count(*) AS versions, max(id) AS latest FROM versions WHERE asset_id = ad.id) v
       CROSS JOIN LATERAL (
         SELECT count(DISTINCT (rule_id, location, quote)) AS findings,
                count(DISTINCT (rule_id, location, quote)) FILTER (WHERE severity = 'high') AS high_findings,
                count(*) FILTER (WHERE decision = 'open' AND version_id = v.latest AND ad.status = ANY($1)) AS open_findings,
                count(*) FILTER (WHERE decision <> 'open') AS decided, count(*) FILTER (WHERE decision = 'dismissed') AS dismissed
         FROM findings WHERE version_id IN (SELECT id FROM versions WHERE asset_id = ad.id)) f
       ORDER BY ad.submitted_at DESC, ad.id DESC`, [OPEN_STATUSES]),
  ]);
  const now = new Date();
  const histories = byAd(events);
  const all = assets.map((asset) => adFact(asset, histories.get(asset.id) ?? [], now));
  const ads = all.filter((ad) => matches(ad, where));
  const shown = new Set(ads.map(({ id }) => id));
  const names = (values: (string | null)[]) => [...new Set(values)].filter((name) => name !== null).sort((a, b) => a.localeCompare(b));
  return {
    metrics: computeMetrics(events.filter(({ assetId }) => shown.has(assetId)), days, now),
    ads, since: now.getTime() - days * DAY,
    partners: names(all.map(({ partner }) => partner)), reviewers: names(all.map(({ reviewer }) => reviewer)),
  };
}

export type AssetRow = Asset & Pick<AdFact, "versions" | "findings" | "highFindings" | "openFindings" | "decided" | "dismissed">;

/** Pure: one row of the ads table, from an ad and its ordered events. Tested directly. */
export function adFact(asset: AssetRow, history: MetricEvent[], now: Date): AdFact {
  const approval = firstApproval(history);
  const moved = history.findLast((event) => event.type in STATUS_AFTER);
  const decision = history.findLast((event) => event.type === "approved" || event.type === "changes_requested");
  const submittedAt = history[0]?.createdAt ?? asset.submittedAt;
  const { id, ref, title, status, product, channel, launchDate, versions, findings, highFindings, openFindings, decided, dismissed } = asset;
  return {
    id, ref, title, status, product, channel, launchDate, versions, findings, highFindings, openFindings, decided, dismissed,
    partner: asset.partnerName, submitter: asset.submitterName, submittedAt,
    reviewer: STAFF.find((person) => person.id === asset.assignedTo)?.name ?? decision?.actorName ?? "Unassigned",
    approvedAt: approval?.at ?? null, hoursToApproval: approval?.hours ?? null, hoursWaiting: approval?.waiting ?? null,
    firstTime: approval ? Number(approval.rounds === 1) : null,
    waitingHours: moved && OPEN_STATUSES.includes(status) ? (now.getTime() - moved.createdAt.getTime()) / HOUR : null,
    leadDays: daysBetween(torontoDay(submittedAt), launchDate),
  };
}

function byAd(events: MetricEvent[]): Map<number, MetricEvent[]> {
  const histories = new Map<number, MetricEvent[]>();
  for (const event of events) {
    const history = histories.get(event.assetId);
    if (history) history.push(event);
    else histories.set(event.assetId, [event]);
  }
  return histories;
}

function firstApproval(history: MetricEvent[]): { at: Date; hours: number; waiting: number; rounds: number } | null {
  const first = history.findIndex((event) => event.type === "approved");
  if (first < 0) return null;
  const until = history.slice(0, first + 1);
  const at = history[first].createdAt;
  return {
    at,
    hours: (at.getTime() - history[0].createdAt.getTime()) / HOUR,
    waiting: hoursWaitingOnCompliance(until),
    rounds: until.filter((event) => event.type === "submitted" || event.type === "revised" || event.type === "edited").length,
  };
}

/** Pure: every dashboard number from ordered events. Tested directly. */
export function computeMetrics(events: MetricEvent[], days: number, now: Date): Metrics {
  const since = now.getTime() - days * DAY;
  const inPeriod = (at: Date) => at.getTime() >= since && at <= now;

  const approvals: NonNullable<ReturnType<typeof firstApproval>>[] = [];
  const open = new Map(BACKLOG.map((status) => [status, [] as number[]]));
  for (const history of byAd(events).values()) {
    const approval = firstApproval(history);
    if (approval && inPeriod(approval.at)) approvals.push(approval);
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
    .sort((a, b) => b.count - a.count || a.ruleId.localeCompare(b.ruleId));
}
