import type { Metadata } from "next";
import Link from "next/link";
import { PageHead } from "@/components/ui";
import { getRule } from "@/lib/core/catalogue";
import { STATUS_LABEL } from "@/lib/core/format";
import type { AssetStatus } from "@/lib/core/types";
import { cookies } from "next/headers";
import { currentStaff } from "@/lib/core/actors";
import { getDashboard, PERIODS } from "@/lib/metrics";
import { duration, NONE, percent } from "@/lib/metrics/custom";
import { layoutCookie, parseLayout, whereSchema } from "@/lib/metrics/layout";
import { DEFAULT_LAYOUT } from "@/lib/metrics/sections";
import { Board } from "./board";
import styles from "./dashboard.module.css";
import { FindingsTable } from "./findings-table";
import { WeeklyChart } from "./weekly-chart";

export const metadata: Metadata = { title: "Dashboard" };

/** The path of an ad, in order, in the colours of the status labels. */
const FLOW: [AssetStatus, "review" | "changes" | "problem" | "approved"][] = [["in_review", "review"], ["changes_requested", "changes"], ["needs_rereview", "problem"], ["approved", "approved"]];
/** One block per ad reads well up to about two rows. The last then has a plus, and the heading gives the count. */
const MOST_BLOCKS = 16;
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
  const params = await searchParams;
  const days = PERIODS.find((period) => String(period) === params.days) ?? 30;
  const where = whereSchema.omit({ status: true }).parse(params);
  const staff = await currentStaff();
  const [{ metrics, ads, since, partners, reviewers }, jar] = await Promise.all([getDashboard(days, where), cookies()]);
  const { firstPassRate, medianRounds } = metrics;
  const periodLink = (period: number) => `/dashboard?${new URLSearchParams([["days", String(period)], ...Object.entries(where).filter(([, value]) => value)])}`;

  const flow = (
      <ul className={styles.flow} data-tour="bottlenecks" aria-label="Where ads are">
        {FLOW.map(([status, tone]) => {
          const { count: ads, oldestDays } = status === "approved" ? { count: metrics.decided, oldestDays: 0 } : metrics.backlog.find((row) => row.status === status) ?? { count: 0, oldestDays: 0 };
          return (
            <li key={status} className={styles[tone]}>
              <h2>{STATUS_LABEL[status]}, {ads}</h2>
              <div className={styles.ads} aria-hidden="true">{Array.from({ length: Math.min(ads, MOST_BLOCKS) }, (_, index) => <i key={index}>{index === MOST_BLOCKS - 1 && ads > MOST_BLOCKS && "+"}</i>)}</div>
              <p className="small muted">{status === "approved" ? `First approvals in the last ${days} days` : ads === 0 ? "Nothing waiting" : `Longest wait: ${oldestDays === 0 ? "under a day" : count(oldestDays, "day")}`}</p>
            </li>
          );
        })}
      </ul>
  );
  const speed = (
        <section className="panel" data-tour="stats">
          <h2>Speed</h2>
          <dl>
            <Stat label="Median time to approval" value={duration(metrics.medianHoursToApproval)} note="First submission to first approval" />
            <Stat label="Of that, waiting on compliance" value={duration(metrics.medianHoursWaiting)} note="Median time in review. The rest is with the submitter" />
            <Stat label="Approved first time" value={firstPassRate === null ? NONE : percent(firstPassRate)} note={medianRounds === null ? "No approvals in this period" : `Median ${count(medianRounds, "version")} per ad`} />
            <Stat label="Ads approved" value={String(metrics.decided)} note={`First approvals in the last ${days} days`} />
          </dl>
        </section>
  );
  const findings = (
    <section className="stack">
      <h2>Most common findings</h2>
      {metrics.topRules.length === 0 ? <p className="muted">No findings were decided in this period.</p>
        : <FindingsTable rules={metrics.topRules.map((rule) => ({ ...rule, name: getRule(rule.ruleId).name }))} />}
      <p className="small muted">A rule that is often dismissed may be raising false alarms.</p>
    </section>
  );
  return (
    <>
      <PageHead title="Dashboard" actions={(
        <nav className="tabs" aria-label="Period">
          {PERIODS.map((period) => (
            <Link key={period} href={periodLink(period)} scroll={false} aria-current={period === days ? "page" : undefined}>Last {period} days</Link>
          ))}
        </nav>
      )}>
        How fast ads get through review, and where they wait. These figures come from sample data, plus anything done in this demo. They do not measure a real team.
      </PageHead>
      {/* The key loads the other person's own setup after switching. */}
      <Board key={staff.id} saved={parseLayout(jar.get(layoutCookie(staff.id))?.value) ?? DEFAULT_LAYOUT} drawn={{ flow, weekly: <WeeklyChart weeks={metrics.weekly} />, speed, findings }}
        ads={ads} since={since} days={days} where={where} names={{ partners, reviewers }} />
    </>
  );
}
