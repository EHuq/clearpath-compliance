"use client";
import { useState } from "react";
import { percent, sortBy } from "@/lib/metrics/custom";
import { SortHeader } from "./sort-header";

interface Row { ruleId: string; name: string; count: number; dismissedRate: number }
const COLUMNS = [["name", "Rule"], ["count", "Decided"], ["dismissedRate", "Dismissed"]] as const;
const FEW = 5;

/** Findings by rule. Sorting covers every rule, not only the five on show. */
export function FindingsTable({ rules }: { rules: Row[] }) {
  const [sort, setSort] = useState<{ by: (typeof COLUMNS)[number][0]; down: boolean }>({ by: "count", down: true });
  const [all, setAll] = useState(false);
  const sorted = sortBy(rules, (rule) => rule[sort.by], sort.down);
  return (
    <>
      <div className="table-wrap">
        <table>
          <thead><tr>{COLUMNS.map(([key, label]) => (
            <SortHeader key={key} label={label} numeric={key !== "name"} sorted={sort.by === key ? (sort.down ? "down" : "up") : null}
              onSort={() => setSort({ by: key, down: sort.by === key ? !sort.down : key !== "name" })} />
          ))}</tr></thead>
          <tbody>
            {(all ? sorted : sorted.slice(0, FEW)).map((rule) => (
              <tr key={rule.ruleId}><td>{rule.name}</td><td className="num">{rule.count}</td><td className="num">{percent(rule.dismissedRate)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {rules.length > FEW && <div><button type="button" className="button button-small" onClick={() => setAll(!all)}>{all ? `Show the first ${FEW}` : `Show all ${rules.length}`}</button></div>}
    </>
  );
}
