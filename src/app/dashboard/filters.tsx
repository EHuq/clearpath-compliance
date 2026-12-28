"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";
import { CHANNEL_LABEL, PRODUCT_LABEL } from "@/lib/core/format";
import { partnerSource, sourceLabel, type Where } from "@/lib/metrics/custom";
import styles from "./dashboard.module.css";

export interface Names { partners: string[]; reviewers: string[] }
export type Options = [value: string, label: string][];

/** The choices for each filter. The metric form offers the same ones. */
export function filterOptions({ partners, reviewers }: Names): [keyof Where, string, Options][] {
  return [
    ["product", "Product", Object.entries(PRODUCT_LABEL)],
    ["channel", "Channel", Object.entries(CHANNEL_LABEL)],
    ["source", "Source", ["internal", "affiliate", ...partners.map(partnerSource)].map((source) => [source, sourceLabel(source)])],
    ["reviewer", "Reviewer", reviewers.map((name) => [name, name])],
  ];
}

/** Filters every section at once. They live in the address, so a filtered dashboard can be sent as a link. */
export function Filters({ where, days, names }: { where: Where; days: number; names: Names }) {
  const router = useRouter();
  const path = usePathname();
  const [busy, start] = useTransition();
  const href = (next: Where) => `${path}?${new URLSearchParams([["days", String(days)], ...Object.entries(next).filter(([, value]) => value)])}`;
  const active = Object.values(where).some(Boolean);
  return (
    <div className={styles.filters} role="search" aria-label="Filter the dashboard" aria-busy={busy}>
      {filterOptions(names).map(([key, label, options]) => (
        <label key={key}>
          {label}
          <select className="input input-small" value={where[key] ?? ""} data-on={Boolean(where[key])} onChange={(event) => { const { value } = event.target; start(() => router.replace(href({ ...where, [key]: value }), { scroll: false })); }}>
            <option value="">All</option>
            {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
        </label>
      ))}
      {active && <Link className="button button-small button-plain" href={href({})} scroll={false}>Clear filters</Link>}
      <span className="small muted" role="status">{busy ? "Updating…" : ""}</span>
    </div>
  );
}
