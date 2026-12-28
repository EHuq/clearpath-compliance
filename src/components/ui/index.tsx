/** Shared building blocks. Owned by F1. Safe in both server and client components. */
import type { ReactNode } from "react";
import { capBlocks } from "./blocks";
import { getRule } from "@/lib/core/catalogue";
import { SEVERITY_LABEL, STATUS_LABEL } from "@/lib/core/format";
import { SEVERITIES, type AssetStatus, type NewFinding, type Severity } from "@/lib/core/types";

export function PageHead({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-head">
      <div><h1>{title}</h1>{children && <p>{children}</p>}</div>
      {actions && <div className="row">{actions}</div>}
    </header>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><h2>{title}</h2>{children && <div className="muted">{children}</div>}</div>;
}

export function Notice({ tone, children }: { tone?: "warn" | "error" | "good"; children: ReactNode }) {
  return <div className={`notice${tone ? ` notice-${tone}` : ""}`} role={tone === "error" ? "alert" : "status"}>{children}</div>;
}

const STATUS_TONE: Record<AssetStatus, string> = {
  in_review: "badge-review", changes_requested: "badge-changes", approved: "badge-approved", needs_rereview: "badge-problem", withdrawn: "",
};
export function StatusBadge({ status }: { status: AssetStatus }) {
  return <span className={`badge ${STATUS_TONE[status]}`}>{STATUS_LABEL[status]}</span>;
}

export function SeverityLabel({ severity }: { severity: Severity }) {
  return <span className={`level level-${severity}`}>{SEVERITY_LABEL[severity]}</span>;
}

/** One box per entry of `tones`, which are class names. Past `max`, the last box is a plus. Write the full number beside it. */
export function Blocks({ tones, max }: { tones: string[]; max?: number }) {
  const { shown, more } = capBlocks(tones, max);
  return <span className="blocks" aria-hidden="true">{shown.map((tone, index) => <i key={index} className={more && index === shown.length - 1 ? `${tone} more` : tone} />)}</span>;
}

/** How many findings an ad has: one block each, and the counts in words. */
export function FindingBlocks({ counts }: { counts: Record<Severity, number> }) {
  const found = SEVERITIES.filter((severity) => counts[severity] > 0);
  if (found.length === 0) return <span>No open findings</span>;
  return (
    <span className="row" style={{ gap: "2px 8px" }}>
      <Blocks tones={found.flatMap((severity) => Array<string>(counts[severity]).fill(severity))} />
      {found.map((severity) => `${counts[severity]} ${SEVERITY_LABEL[severity].toLowerCase()}`).join(", ")}
    </span>
  );
}

/** Short facts about one thing on one line, each under its label. Long text is cut, with all of it on hover. Mark a fact `whole` when a cut would make it useless. */
export function Facts({ items }: { items: [label: string, value: ReactNode, whole?: "whole"][] }) {
  return <dl className="facts">{items.map(([label, value, whole]) => <div key={label} className={whole}><dt>{label}</dt><dd className={typeof value === "string" ? "cut" : undefined} title={typeof value === "string" ? value : undefined}>{value}</dd></div>)}</dl>;
}

/** Label, hint and error around one control. Give the control `fieldProps(name, error, hint)`. */
export function Field({ name, label, hint, error, children }: { name: string; label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      {hint && <span className="hint" id={`${name}-hint`}>{hint}</span>}
      {children}
      {error && <span className="error" id={`${name}-error`}>{error}</span>}
    </div>
  );
}
export function fieldProps(name: string, error?: string, hint?: string) {
  const describedBy = [hint && `${name}-hint`, error && `${name}-error`].filter(Boolean).join(" ");
  return { id: name, name, className: "input", "aria-invalid": error ? true : undefined, "aria-describedby": describedBy || undefined };
}

/** One finding: what is wrong, the exact words, the source and the fix. Pass decision buttons as children, and `number` where the ad text refers to it. `brief` leaves out the advice, for one that is settled. */
export function FindingItem({ finding, number, brief, children }: { finding: NewFinding; number?: ReactNode; brief?: boolean; children?: ReactNode }) {
  const rule = getRule(finding.ruleId);
  return (
    <article className="finding">
      <div className="finding-head">
        <h3>{number}{rule.name}</h3>
        <SeverityLabel severity={finding.severity} />
      </div>
      {finding.quote && <blockquote><mark className={finding.severity}>{finding.quote}</mark></blockquote>}
      {!brief && <>
        <p>{finding.explanation}</p>
        <p><span className="label">Fix:</span> {finding.suggestedFix}</p>
        <p className="small muted">
          {rule.url ? <a href={rule.url} target="_blank" rel="noreferrer">{rule.citation}</a> : rule.citation}
          {finding.origin === "ai" ? ", found by AI" : ", found by a fixed rule"}
        </p>
      </>}
      {children}
    </article>
  );
}
