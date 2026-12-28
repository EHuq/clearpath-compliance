"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { formatDay } from "@/lib/core/format";
import { StatusBadge } from "@/components/ui";
import { adsCsv, COLUMN_IDS, COLUMNS, formatValue, inScope, SCOPE_IDS, SCOPES, sortBy, type AdFact, type ColumnId, type MeasureId, type ScopeId, type SortKey, type TableView } from "@/lib/metrics/custom";
import styles from "./dashboard.module.css";
import { SortHeader } from "./sort-header";

const PAGE = 10;
const info = (id: ColumnId): { label: string; value: (ad: AdFact) => string | number | null; measure?: MeasureId; date?: boolean } => COLUMNS[id];

function cell(ad: AdFact, id: ColumnId) {
  const { value, measure, date } = info(id);
  if (id === "status") return <StatusBadge status={ad.status} />;
  const found = value(ad);
  if (found === null) return <span className="muted">None</span>;
  return measure ? formatValue(measure, Number(found)) : date ? formatDay(String(found)) : found;
}

/** Every ad behind the numbers, like the team's spreadsheet: search it, sort any column, choose the columns, download it. */
export function AdsTable({ ads, since, view, onChange }: { ads: AdFact[]; since: number; view: TableView; onChange: (view: TableView) => void }) {
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE);
  const chooser = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: PointerEvent) => { if (chooser.current && !chooser.current.contains(event.target as Node)) chooser.current.open = false; };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);
  const words = search.trim().toLowerCase();
  const found = ads.filter((ad) => inScope(ad, view.show, since) && (!words || [ad.ref, ad.title, ...view.columns.map((id) => info(id).value(ad))].some((value) => String(value ?? "").toLowerCase().includes(words))));
  const sorted = sortBy(found, (ad) => (view.sort === "title" ? ad.title : info(view.sort).value(ad)), view.down);
  const sort = (key: SortKey) => onChange({ ...view, sort: key, down: view.sort === key ? !view.down : key !== "title" && Boolean(info(key).measure) });
  const heading = (key: SortKey, label: string, numeric = false) => <SortHeader key={key} label={label} numeric={numeric} sorted={view.sort === key ? (view.down ? "down" : "up") : null} onSort={() => sort(key)} />;
  const toggle = (id: ColumnId) => {
    const columns = view.columns.includes(id) ? view.columns.filter((other) => other !== id) : COLUMN_IDS.filter((other) => other === id || view.columns.includes(other));
    // A column that is gone can't show why the rows are in this order.
    onChange({ ...view, columns, ...(view.sort === id && !columns.includes(id) ? { sort: "title", down: false } : {}) });
  };
  const download = () => {
    const link = document.createElement("a");
    // The mark at the start makes Excel read the file as UTF-8.
    link.href = URL.createObjectURL(new Blob([`\uFEFF${adsCsv(sorted, view.columns)}`], { type: "text/csv" }));
    link.download = "dashboard-ads.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  return (
    <div className="stack">
      <div className={styles.filters}>
        <label>Show<select className="input input-small" value={view.show} onChange={(event) => onChange({ ...view, show: event.target.value as ScopeId })}>{SCOPE_IDS.map((id) => <option key={id} value={id}>{SCOPES[id]}</option>)}</select></label>
        <label>Search<input type="search" className="input input-small" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Any word in the table" /></label>
        <details ref={chooser} className={styles.columns} onKeyDown={(event) => { if (event.key === "Escape") event.currentTarget.open = false; }} onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false; }}>
          <summary className="button button-small">Columns ({view.columns.length})</summary>
          <fieldset>
            <legend className="spoken">Columns to show</legend>
            {COLUMN_IDS.map((id) => <label key={id}><input type="checkbox" checked={view.columns.includes(id)} onChange={() => toggle(id)} />{info(id).label}</label>)}
          </fieldset>
        </details>
        <button type="button" className="button button-small" onClick={download} disabled={sorted.length === 0}>Download CSV</button>
      </div>
      <p className="small muted" role="status">{sorted.length} {sorted.length === 1 ? "ad" : "ads"}. Press a column heading to sort.</p>
      {sorted.length > 0 && (
        <div className="table-wrap">
          <table className={styles.ledger}>
            <thead><tr>{heading("title", "Ad")}{view.columns.map((id) => heading(id, info(id).label, Boolean(info(id).measure)))}</tr></thead>
            <tbody>
              {sorted.slice(0, shown).map((ad) => (
                <tr key={ad.id}>
                  <td><Link href={`/assets/${ad.ref}`}>{ad.title}</Link><span className="small muted"> {ad.ref}</span></td>
                  {view.columns.map((id) => <td key={id} className={info(id).measure ? "num" : undefined}>{cell(ad, id)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sorted.length > shown && <div><button type="button" className="button button-small" onClick={() => setShown(shown + 50)}>Show more</button></div>}
    </div>
  );
}
