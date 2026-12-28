import styles from "./dashboard.module.css";

/** A column heading that sorts. The arrow and aria-sort both say which way. */
export function SortHeader({ label, numeric, sorted, onSort }: { label: string; numeric?: boolean; sorted: "up" | "down" | null; onSort: () => void }) {
  return (
    <th scope="col" className={numeric ? "num" : undefined} aria-sort={sorted === "up" ? "ascending" : sorted === "down" ? "descending" : "none"}>
      <button type="button" className={styles.sort} onClick={onSort} title={`Sort by ${label.toLowerCase()}`}>
        {label}<span aria-hidden="true">{sorted === "up" ? "↑" : sorted === "down" ? "↓" : "↕"}</span>
      </button>
    </th>
  );
}
