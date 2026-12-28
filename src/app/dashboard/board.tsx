"use client";
import { useRef, useState, useTransition, type ReactNode } from "react";
import { Notice } from "@/components/ui";
import type { AdFact, Where } from "@/lib/metrics/custom";
import { DEFAULT_LAYOUT, SECTION_IDS, SECTIONS, type Layout, type SectionId } from "@/lib/metrics/sections";
import { saveLayoutAction } from "./actions";
import { AdsTable } from "./ads-table";
import styles from "./dashboard.module.css";
import { Filters, type Names } from "./filters";
import { Metrics } from "./metrics";

interface Props {
  saved: Layout;
  /** Sections drawn on the server. The other two are drawn here, because they change without a reload. */
  drawn: Record<Exclude<SectionId, "metrics" | "ads">, ReactNode>;
  ads: AdFact[]; since: number; days: number; where: Where; names: Names;
}
/** These two sit side by side when they are next to each other. */
const isPair = (a?: SectionId, b?: SectionId) => (a === "weekly" && b === "speed") || (a === "speed" && b === "weekly");

/** The dashboard as this person set it up: which sections, in what order, with their own metrics and table. */
export function Board({ saved, drawn, ads, since, days, where, names }: Props) {
  const [layout, setLayout] = useState(saved);
  const [arranging, setArranging] = useState(false);
  const [error, setError] = useState("");
  const [, start] = useTransition();
  const latest = useRef(0);
  const { sections, metrics, table } = layout;

  const change = (part: Partial<Layout>) => {
    const next = { ...layout, ...part };
    const turn = ++latest.current;
    setLayout(next);
    start(async () => {
      const result = await saveLayoutAction(next).catch(() => ({ ok: false as const, error: "We couldn't save this change. Check your connection and try again." }));
      if (turn === latest.current) setError(result.ok ? "" : `${result.error} It will be lost when you reload.`);
    });
  };
  const move = (index: number, by: number) => {
    const next = [...sections];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    change({ sections: next });
  };
  const hidden = SECTION_IDS.filter((id) => !sections.includes(id));

  const draw = (id: SectionId) => {
    if (id === "metrics") return <section className="panel stack" data-tour="metrics"><Metrics metrics={metrics} data={{ ads, since, days, names }} arranging={arranging} onChange={(next) => change({ metrics: next })} /></section>;
    if (id === "ads") return <section className="panel stack" data-tour="ads-table"><h2>{SECTIONS.ads}</h2><AdsTable ads={ads} since={since} view={table} onChange={(next) => change({ table: next })} /></section>;
    return drawn[id];
  };
  const section = (id: SectionId, index: number) => (
    <div key={id} className={styles.section}>
      {arranging && (
        <div className={styles.handle}>
          <strong>{SECTIONS[id]}</strong>
          <button type="button" className="button button-small" disabled={index === 0} onClick={() => move(index, -1)} aria-label={`Move ${SECTIONS[id]} up`}>↑ Up</button>
          <button type="button" className="button button-small" disabled={index === sections.length - 1} onClick={() => move(index, 1)} aria-label={`Move ${SECTIONS[id]} down`}>↓ Down</button>
          <button type="button" className="button button-small" onClick={() => change({ sections: sections.filter((other) => other !== id) })} aria-label={`Hide ${SECTIONS[id]}`}>Hide</button>
        </div>
      )}
      {draw(id)}
    </div>
  );

  const blocks: ReactNode[] = [];
  for (let index = 0; index < sections.length; index += 1) {
    const [id, next] = [sections[index], sections[index + 1]];
    if (isPair(id, next)) {
      blocks.push(<div key={`${id}-${next}`} className={styles.overview} data-first={id}>{section(id, index)}{section(next, index + 1)}</div>);
      index += 1;
    } else blocks.push(section(id, index));
  }

  return (
    <>
      <div className={styles.toolbar}>
        <Filters where={where} days={days} names={names} />
        <button type="button" className={`button button-small${arranging ? " button-primary" : ""}`} aria-pressed={arranging} onClick={() => setArranging(!arranging)}>{arranging ? "Done" : "Customize"}</button>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {arranging && (
        <div className={`notice ${styles.arrange}`}>
          <span>Move sections up or down, or hide the ones you don&apos;t use. Changes save as you go.</span>
          {hidden.map((id) => <button key={id} type="button" className="button button-small" onClick={() => change({ sections: [...sections, id] })}>Show {SECTIONS[id]}</button>)}
          <button type="button" className="button button-small" onClick={() => change({ sections: DEFAULT_LAYOUT.sections })}>Reset sections</button>
        </div>
      )}
      {blocks.length > 0 ? blocks : <p className="muted">Every section is hidden. Press Customize to bring one back.</p>}
    </>
  );
}
