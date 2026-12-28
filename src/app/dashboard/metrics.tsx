"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { STATUS_LABEL } from "@/lib/core/format";
import {
  calculationLabels, computeCustom, formatValue, GROUPS, hasCalculation, isDateGroup, LIMIT_MEASURES, LIMIT_WORDS, MEASURES, metricName, metricNote, ORDERS, SCOPES,
  type AdFact, type CustomMetric, type GroupId, type Limit, type MeasureId, type Where,
} from "@/lib/metrics/custom";
import { EXAMPLES, MAX_METRICS, newMetric } from "@/lib/metrics/sections";
import styles from "./dashboard.module.css";
import { filterOptions, type Names, type Options } from "./filters";

interface Data { ads: AdFact[]; since: number; days: number; names: Names }
const FEW = 6;

/** One metric: a figure, or a bar for each group. */
function MetricView({ metric, data, children }: { metric: CustomMetric; data: Data; children?: ReactNode }) {
  const [all, setAll] = useState(false);
  const { value, ads, groups } = computeCustom(metric, data.ads, data.since);
  const max = Math.max(0, ...groups.map((group) => group.value ?? 0));
  const shown = all ? groups : groups.slice(0, FEW);
  return (
    <article className={styles.metric}>
      <header><h3>{metricName(metric)}</h3>{children}</header>
      {ads === 0 ? <p className="muted">No ads match.</p> : metric.group === null ? <p className={styles.figure}>{formatValue(metric.measure, value)}</p> : (
        <ul>
          {shown.map((group) => (
            <li key={group.key}>
              <span>{group.label}</span>
              <span className={styles.track} aria-hidden="true"><i style={{ width: max > 0 ? `${(Math.max(0, group.value ?? 0) / max) * 100}%` : 0 }} /></span>
              <span className={group.value === null ? "small muted" : styles.value}>{formatValue(metric.measure, group.value)}</span>
            </li>
          ))}
        </ul>
      )}
      {groups.length > FEW && <div><button type="button" className="button button-small button-plain" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${groups.length}`}</button></div>}
      <p className="small muted">{metricNote(metric, data.days)}</p>
    </article>
  );
}

function Pick<T extends string>({ label, value, options, onPick, none }: { label: string; value: T | ""; options: Options; onPick: (value: T) => void; none?: string }) {
  return (
    <label className={styles.pick}>
      {label}
      <select className="input" value={value} onChange={(event) => onPick(event.target.value as T)}>
        {none !== undefined && <option value="">{none}</option>}
        {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    </label>
  );
}
const entries = (labels: Record<string, string>): Options => Object.entries(labels);
const labels = (items: Record<string, { label: string }>): Options => Object.entries(items).map(([id, { label }]) => [id, label]);

/** Builds or changes a metric. The result beside the form follows every choice. */
function MetricForm({ start, data, onSave, onCancel, onRemove }: { start: CustomMetric; data: Data; onSave: (metric: CustomMetric) => void; onCancel: () => void; onRemove?: () => void }) {
  const [metric, setMetric] = useState(start);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); heading.current?.scrollIntoView({ block: "nearest" }); }, []);
  const set = (change: Partial<CustomMetric>) => setMetric({ ...metric, ...change });
  const { limit, where } = metric;
  const setLimit = (change: Partial<Limit>) => set({ limit: { of: "versions", is: "least", value: 2, ...limit, ...change } });
  const narrowed = limit !== null || Object.values(where).some(Boolean);
  return (
    <form className={styles.editor} data-tour="metric-form" onSubmit={(event) => { event.preventDefault(); onSave({ ...metric, name: metric.name.trim() }); }}>
      <div className="stack">
        <h3 ref={heading} tabIndex={-1}>{onRemove ? "Edit metric" : "New metric"}</h3>
        {!onRemove && (
          <div className={styles.examples}>
            <span className="muted">Start from an example, or choose below:</span>
            {EXAMPLES.map(([name, choices]) => <button key={name} type="button" className="button button-small" onClick={() => setMetric(newMetric(choices))}>{name}</button>)}
          </div>
        )}
        <div className={styles.fields}>
          <Pick<MeasureId> label="What to measure" value={metric.measure} options={labels(MEASURES)} onPick={(measure) => set({ measure, scope: MEASURES[measure].scope })} />
          {hasCalculation(metric.measure) && <Pick label="Calculate" value={metric.calculation} options={entries(calculationLabels(metric.measure))} onPick={(calculation) => set({ calculation })} />}
          <Pick label="Which ads" value={metric.scope} options={entries(SCOPES)} onPick={(scope) => set({ scope })} />
          <Pick<GroupId> label="Split by" value={metric.group ?? ""} none="Don't split, show one number" options={labels(GROUPS)} onPick={(group) => set({ group: group || null })} />
          {metric.group && !isDateGroup(metric.group) && <Pick label="Order" value={metric.order} options={entries(ORDERS)} onPick={(order) => set({ order })} />}
        </div>
        <details open={narrowed || undefined}>
          <summary>Only count some ads</summary>
          <div className={styles.fields}>
            {([["status", "Status", entries(STATUS_LABEL)], ...filterOptions(data.names)] as [keyof Where, string, Options][]).map(([key, label, options]) => (
              <Pick key={key} label={label} value={where[key] ?? ""} none="Any" options={options} onPick={(value) => set({ where: { ...where, [key]: value || undefined } })} />
            ))}
            <Pick<Limit["of"]> label="Only where" value={limit?.of ?? ""} none="No limit" options={LIMIT_MEASURES.map((id) => [id, MEASURES[id].label])} onPick={(of) => (of ? setLimit({ of }) : set({ limit: null }))} />
            {limit && <Pick label="Is" value={limit.is} options={entries(LIMIT_WORDS)} onPick={(is) => setLimit({ is })} />}
            {limit && <label className={styles.pick}>Number<input type="number" className="input" min={0} max={10000} step="any" required value={Number.isNaN(limit.value) ? "" : limit.value} onChange={(event) => setLimit({ value: event.target.valueAsNumber })} /></label>}
          </div>
        </details>
        <label className={styles.pick}>Name (optional)<input className="input" maxLength={60} value={metric.name} placeholder={metricName({ ...metric, name: "" })} onChange={(event) => set({ name: event.target.value })} /></label>
        <div className="row">
          <button type="submit" className="button button-primary">{onRemove ? "Save changes" : "Add to dashboard"}</button>
          <button type="button" className="button" onClick={onCancel}>Cancel</button>
          {onRemove && <button type="button" className="button button-plain" onClick={onRemove}>Remove metric</button>}
        </div>
      </div>
      <div className={styles.preview}><p className="small muted">Preview</p><MetricView metric={metric} data={data} /></div>
    </form>
  );
}

/** The person's own metrics. `arranging` adds buttons to move and remove them. */
export function Metrics({ metrics, data, arranging, onChange }: { metrics: CustomMetric[]; data: Data; arranging: boolean; onChange: (metrics: CustomMetric[]) => void }) {
  /** The id being edited, "new", or null. */
  const [editing, setEditing] = useState<string | null>(null);
  const add = useRef<HTMLButtonElement>(null);
  const close = () => { setEditing(null); requestAnimationFrame(() => add.current?.focus({ preventScroll: true })); };
  const without = (id: string) => metrics.filter((metric) => metric.id !== id);
  const move = (index: number, by: number) => {
    const next = [...metrics];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    onChange(next);
  };
  const full = metrics.length >= MAX_METRICS;
  return (
    <>
      <div className={styles.head}>
        <h2>Your metrics</h2>
        {full && <span className="small muted">{MAX_METRICS} is the most you can have.</span>}
        <button ref={add} type="button" className="button button-small button-primary" data-tour="add-metric" onClick={() => setEditing("new")} disabled={full || editing === "new"}>Add a metric</button>
      </div>
      {editing === "new" && <MetricForm start={newMetric()} data={data} onCancel={close} onSave={(metric) => { onChange([...metrics, { ...metric, id: crypto.randomUUID().slice(0, 8) }]); close(); }} />}
      {metrics.length === 0 && editing === null && <p className="muted">Nothing here yet. Add a metric to count, average or compare anything about your ads.</p>}
      <div className={styles.metrics}>
        {metrics.map((metric, index) => (editing === metric.id ? (
          <MetricForm key={metric.id} start={metric} data={data} onCancel={close} onRemove={() => { onChange(without(metric.id)); close(); }}
            onSave={(changed) => { onChange(metrics.map((other) => (other.id === metric.id ? changed : other))); close(); }} />
        ) : (
          <MetricView key={metric.id} metric={metric} data={data}>
            {arranging ? (
              <span className={styles.moves}>
                <button type="button" className="button button-small" disabled={index === 0} onClick={() => move(index, -1)} aria-label={`Move ${metricName(metric)} earlier`}>←</button>
                <button type="button" className="button button-small" disabled={index === metrics.length - 1} onClick={() => move(index, 1)} aria-label={`Move ${metricName(metric)} later`}>→</button>
                <button type="button" className="button button-small" onClick={() => onChange(without(metric.id))} aria-label={`Remove ${metricName(metric)}`}>Remove</button>
              </span>
            ) : <button type="button" className="button button-small button-plain" onClick={() => setEditing(metric.id)} aria-label={`Edit ${metricName(metric)}`}>Edit</button>}
          </MetricView>
        )))}
      </div>
    </>
  );
}
