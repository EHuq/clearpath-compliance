import type { CSSProperties } from "react";
import { formatDay } from "@/lib/core/format";
import type { Metrics } from "@/lib/metrics";
import styles from "./dashboard.module.css";

const SERIES = [["submitted", "Submitted"], ["approved", "Approved"]] as const;
/** The most boxes in one bar. The top one then has a plus, and the number above gives the count. */
const MOST = 12;
/** The scale never stops below this, so one ad is a box and not a tall bar. */
const FEWEST = 4;
const shortDay = (day: string) => formatDay(day).replace(/, \d+$/, "");

/** Submitted and approved ads per week, one block for each ad. Plain HTML, so it needs no script. */
export function WeeklyChart({ weeks }: { weeks: Metrics["weekly"] }) {
  const boxes = (ads: number) => Math.min(ads, MOST);
  const max = Math.max(FEWEST, ...weeks.flatMap((week) => [boxes(week.submitted), boxes(week.approved)]));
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
                  {SERIES.map(([key]) => <span key={key} className={`${styles.bar} ${styles[key]}`} style={{ height: `${(boxes(week[key]) / max) * 100}%`, "--ads": boxes(week[key]) } as CSSProperties}><em>{week[key] || ""}</em>{week[key] > MOST && <b>+</b>}</span>)}
                </div>
                <span className={styles.week} aria-hidden="true">{shortDay(week.weekStart)}</span>
                <span className={styles.tip} aria-hidden="true">{text}</span>
              </li>
            );
          })}
        </ol>
      </div>
      <p className="small muted">Each block is one ad{max === MOST && ", and a plus means there are more"}. Weeks start on Monday. The first and last week can be partial.</p>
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
