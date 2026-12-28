import type { CSSProperties } from "react";
import { formatDay } from "@/lib/core/format";
import type { Metrics } from "@/lib/metrics";
import styles from "./dashboard.module.css";

const SERIES = [["submitted", "Submitted"], ["approved", "Approved"]] as const;
const shortDay = (day: string) => formatDay(day).replace(/, \d+$/, "");

/** Submitted and approved ads per week, one block for each ad. Plain HTML, so it needs no script. */
export function WeeklyChart({ weeks }: { weeks: Metrics["weekly"] }) {
  const max = Math.max(1, ...weeks.flatMap((week) => [week.submitted, week.approved]));
  // Past this, single ads are too thin to count, so the bars are solid.
  const gap = max > 20 ? "0px" : "3px";
  return (
    <section className={`panel stack ${styles.shrink}`} aria-labelledby="weekly-title" data-tour="weekly">
      <div className="row">
        <h2 id="weekly-title">Ads per week</h2>
        <ul className={styles.legend}>
          {SERIES.map(([key, label]) => <li key={key}><span className={`${styles.swatch} ${styles[key]}`} />{label}</li>)}
        </ul>
      </div>
      <div className={styles.chart}>
        <ol className={styles.weeks} data-many={weeks.length > 7}>
          {weeks.map((week) => {
            const text = `Week of ${shortDay(week.weekStart)}: ${week.submitted} submitted, ${week.approved} approved`;
            return (
              <li key={week.weekStart} tabIndex={0} aria-label={text}>
                <div className={styles.bars}>
                  {SERIES.map(([key]) => <span key={key} className={`${styles.bar} ${styles[key]}`} style={{ height: `${(week[key] / max) * 100}%`, "--ads": week[key], "--gap": gap } as CSSProperties}><em>{week[key] || ""}</em></span>)}
                </div>
                <span className={styles.week} aria-hidden="true">{shortDay(week.weekStart)}</span>
                <span className={styles.tip} aria-hidden="true">{text}</span>
              </li>
            );
          })}
        </ol>
      </div>
      <p className="small muted">Each block is one ad. Weeks start on Monday. The first and last week can be partial.</p>
      <details>
        <summary>Show as a table</summary>
        <table>
          <thead><tr><th scope="col">Week of</th><th scope="col" className="num">Submitted</th><th scope="col" className="num">Approved</th></tr></thead>
          <tbody>{weeks.map((week) => <tr key={week.weekStart}><td>{formatDay(week.weekStart)}</td><td className="num">{week.submitted}</td><td className="num">{week.approved}</td></tr>)}</tbody>
        </table>
      </details>
    </section>
  );
}
