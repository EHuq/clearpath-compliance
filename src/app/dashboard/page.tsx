import type { Metadata } from "next";
import Link from "next/link";
import { Notice, PageHead, StatusBadge } from "@/components/ui";
import { getRule } from "@/lib/core/catalogue";
import type { AssetStatus } from "@/lib/core/types";
import { getMetrics } from "@/lib/metrics";
import styles from "./dashboard.module.css";
import { WeeklyChart } from "./weekly-chart";

export const metadata: Metadata = { title: "Dashboard" };

const NONE = "Not enough data";
const oneDecimal = (value: number) => String(Math.round(value * 10) / 10);
const duration = (hours: number | null) => (hours === null ? NONE : hours < 48 ? `${oneDecimal(hours)} hours` : `${oneDecimal(hours / 24)} days`);
const percent = (share: number) => `${Math.round(share * 100)}%`;
const count = (value: number, noun: string) => `${value} ${noun}${value === 1 ? "" : "s"}`;

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="panel stack-tight">
      <dt className="muted">{label}</dt>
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
        <nav className="row" aria-label="Period">
          {([30, 90] as const).map((option) => (
            <Link key={option} href={`/dashboard?days=${option}`} aria-current={option === days ? "page" : undefined}
              className={`button button-small${option === days ? " button-primary" : ""}`}>Last {option} days</Link>
          ))}
        </nav>
      )}>How fast ads get through review, and where they wait.</PageHead>
      <Notice>These figures come from sample data, plus anything done in this demo. They do not measure a real team.</Notice>

      <dl className={`grid-2 ${styles.stats}`} data-tour="stats">
        <Stat label="Median time to approval" value={duration(metrics.medianHoursToApproval)} note="First submission to first approval" />
        <Stat label="Of that, waiting on compliance" value={duration(metrics.medianHoursWaiting)} note="Median time in review. The rest is with the submitter" />
        <Stat label="Approved first time" value={firstPassRate === null ? NONE : percent(firstPassRate)} note={medianRounds === null ? "No approvals in this period" : `Median ${count(medianRounds, "version")} per ad`} />
        <Stat label="Ads approved" value={String(metrics.decided)} note={`First approvals in the last ${days} days`} />
      </dl>

      <WeeklyChart weeks={metrics.weekly} />

      <div className={`grid-2 ${styles.shrink}`} data-tour="bottlenecks">
        <section className={`stack-tight ${styles.shrink}`}>
          <h2>Open now</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th scope="col">Status</th><th scope="col" className="num">Ads</th><th scope="col" className="num">Longest wait</th></tr></thead>
              <tbody>
                {metrics.backlog.map(({ status, count: ads, oldestDays }) => (
                  <tr key={status}>
                    <td><StatusBadge status={status as AssetStatus} /></td>
                    <td className="num">{ads}</td>
                    <td className="num">{ads === 0 ? "None" : oldestDays === 0 ? "Under a day" : count(oldestDays, "day")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted">Time since each ad entered its current status.</p>
        </section>
        <section className={`stack-tight ${styles.shrink}`}>
          <h2>Most common findings</h2>
          {metrics.topRules.length === 0 ? <div className="panel muted">No findings were decided in this period.</div> : (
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
      </div>
    </>
  );
}
