import type { Metadata } from "next";
import Link from "next/link";
import { PageHead } from "@/components/ui";
import { getRule } from "@/lib/core/catalogue";
import { STATUS_LABEL } from "@/lib/core/format";
import type { AssetStatus } from "@/lib/core/types";
import { getMetrics } from "@/lib/metrics";
import styles from "./dashboard.module.css";
import { WeeklyChart } from "./weekly-chart";

export const metadata: Metadata = { title: "Dashboard" };

/** The path of an ad, in order, in the colours of the status labels. */
const FLOW: [AssetStatus, "review" | "changes" | "problem" | "approved"][] = [["in_review", "review"], ["changes_requested", "changes"], ["needs_rereview", "problem"], ["approved", "approved"]];
/** One block per ad reads well up to about two rows. */
const MOST_BLOCKS = 16;
const NONE = "Not enough data";
const oneDecimal = (value: number) => String(Math.round(value * 10) / 10);
const duration = (hours: number | null) => (hours === null ? NONE : hours < 48 ? `${oneDecimal(hours)} hours` : `${oneDecimal(hours / 24)} days`);
const percent = (share: number) => `${Math.round(share * 100)}%`;
const count = (value: number, noun: string) => `${value} ${noun}${value === 1 ? "" : "s"}`;

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className={styles.stat}>
      <dt>{label}</dt>
      <dd className={value === NONE ? "muted" : styles.value}>{value}</dd>
      <dd className="small muted">{note}</dd>
    </div>
  );
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const days = (await searchParams).days === "90" ? 90 : 30;
  const metrics = await getMetrics(days);
  const { firstPassRate, medianRounds } = metrics;
  return (
    <>
      <PageHead title="Dashboard" actions={(
        <nav className="tabs" aria-label="Period">
          {([30, 90] as const).map((option) => (
            <Link key={option} href={`/dashboard?days=${option}`} aria-current={option === days ? "page" : undefined}>Last {option} days</Link>
          ))}
        </nav>
      )}>
        How fast ads get through review, and where they wait. These figures come from sample data, plus anything done in this demo. They do not measure a real team.
      </PageHead>

      <ul className={styles.flow} data-tour="bottlenecks" aria-label="Where ads are">
        {FLOW.map(([status, tone]) => {
          const { count: ads, oldestDays } = status === "approved" ? { count: metrics.decided, oldestDays: 0 } : metrics.backlog.find((row) => row.status === status) ?? { count: 0, oldestDays: 0 };
          return (
            <li key={status} className={styles[tone]}>
              <h2>{STATUS_LABEL[status]}, {ads}</h2>
              <div className={styles.ads} aria-hidden="true">{Array.from({ length: Math.min(ads, MOST_BLOCKS) }, (_, index) => <i key={index} />)}{ads > MOST_BLOCKS && <span className="small muted">and {ads - MOST_BLOCKS} more</span>}</div>
              <p className="small muted">{status === "approved" ? `First approvals in the last ${days} days` : ads === 0 ? "Nothing waiting" : `Longest wait: ${oldestDays === 0 ? "under a day" : count(oldestDays, "day")}`}</p>
            </li>
          );
        })}
      </ul>

      <div className={styles.overview}>
        <WeeklyChart weeks={metrics.weekly} />
        <section className="panel" data-tour="stats">
          <h2>Speed</h2>
          <dl>
            <Stat label="Median time to approval" value={duration(metrics.medianHoursToApproval)} note="First submission to first approval" />
            <Stat label="Of that, waiting on compliance" value={duration(metrics.medianHoursWaiting)} note="Median time in review. The rest is with the submitter" />
            <Stat label="Approved first time" value={firstPassRate === null ? NONE : percent(firstPassRate)} note={medianRounds === null ? "No approvals in this period" : `Median ${count(medianRounds, "version")} per ad`} />
            <Stat label="Ads approved" value={String(metrics.decided)} note={`First approvals in the last ${days} days`} />
          </dl>
        </section>
      </div>

      <section className="stack">
        <h2>Most common findings</h2>
        {metrics.topRules.length === 0 ? <p className="muted">No findings were decided in this period.</p> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th scope="col">Rule</th><th scope="col" className="num">Decided</th><th scope="col" className="num">Dismissed</th></tr></thead>
              <tbody>
                {metrics.topRules.map((rule) => (
                  <tr key={rule.ruleId}><td>{getRule(rule.ruleId).name}</td><td className="num">{rule.count}</td><td className="num">{percent(rule.dismissedRate)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="small muted">A rule that is often dismissed may be raising false alarms.</p>
      </section>
    </>
  );
}
