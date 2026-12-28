import { formatDay } from "@/lib/core/format";
import type { Metrics } from "@/lib/metrics";
import styles from "./dashboard.module.css";

const SERIES = [["submitted", "Submitted"], ["approved", "Approved"]] as const;
const shortDay = (day: string) => formatDay(day).replace(/, \d+$/, "");

/** A whole-number step that gives at most four gridlines. */
function axisStep(max: number): number {
  for (let size = 1; ; size *= 10) for (const step of [size, size * 2, size * 5]) if (max / step <= 4) return step;
}

/** Submitted and approved ads per week. Plain HTML, so it needs no script. */
export function WeeklyChart({ weeks }: { weeks: Metrics["weekly"] }) {
  const max = Math.max(1, ...weeks.flatMap((week) => [week.submitted, week.approved]));
  const step = axisStep(max);
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: top / step + 1 }, (_, index) => index * step);
  return (
    <section className={`panel stack ${styles.shrink}`} aria-labelledby="weekly-title" data-tour="weekly">
      <div className="row">
        <h2 id="weekly-title">Ads per week</h2>
        <ul className={styles.legend}>
          {SERIES.map(([key, label]) => <li key={key}><span className={`${styles.swatch} ${styles[key]}`} />{label}</li>)}
        </ul>
      </div>
      <div className={styles.chart}>
        <div className={styles.plot} aria-hidden="true">
          {ticks.map((tick) => <div key={tick} className={styles.grid} style={{ bottom: `${(tick / top) * 100}%` }}><span>{tick}</span></div>)}
        </div>
        <ol className={styles.weeks} data-many={weeks.length > 7}>
          {weeks.map((week) => {
            const text = `Week of ${shortDay(week.weekStart)}: ${week.submitted} submitted, ${week.approved} approved`;
            return (
              <li key={week.weekStart} tabIndex={0} aria-label={text}>
                <div className={styles.bars}>
                  {SERIES.map(([key]) => <span key={key} className={`${styles.bar} ${styles[key]}`} style={{ height: `${(week[key] / top) * 100}%` }} />)}
                </div>
                <span className={styles.week} aria-hidden="true">{shortDay(week.weekStart)}</span>
                <span className={styles.tip} aria-hidden="true">{text}</span>
              </li>
            );
          })}
        </ol>
      </div>
      <p className="small muted">Weeks start on Monday. The first and last week can be partial.</p>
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
