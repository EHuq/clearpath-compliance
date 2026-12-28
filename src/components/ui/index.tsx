/** Shared building blocks. Owned by F1. Safe in both server and client components. */
import type { ReactNode } from "react";
import { getRule } from "@/lib/core/catalogue";
import { SEVERITY_LABEL, STATUS_LABEL } from "@/lib/core/format";
import type { AssetStatus, NewFinding, Severity } from "@/lib/core/types";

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
  in_review: "badge-accent", changes_requested: "badge-medium", approved: "badge-good", needs_rereview: "badge-high", withdrawn: "",
};
export function StatusBadge({ status }: { status: AssetStatus }) {
  return <span className={`badge ${STATUS_TONE[status]}`}>{STATUS_LABEL[status]}</span>;
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  return <span className={`badge badge-${severity}`}>{SEVERITY_LABEL[severity]}</span>;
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

/** One finding: what is wrong, the exact words, the source and the fix. Pass decision buttons as children. */
export function FindingCard({ finding, children }: { finding: NewFinding; children?: ReactNode }) {
  const rule = getRule(finding.ruleId);
  return (
    <article className="panel finding">
      <div className="row">
        <SeverityBadge severity={finding.severity} />
        <h3>{rule.name}</h3>
      </div>
      {finding.quote && <blockquote>{finding.quote}</blockquote>}
      <p>{finding.explanation}</p>
      <p><span className="label">Fix:</span> {finding.suggestedFix}</p>
      <p className="small muted">
        {rule.url ? <a href={rule.url} target="_blank" rel="noreferrer">{rule.citation}</a> : rule.citation}
        {" · "}{finding.origin === "ai" ? "AI suggestion" : "Fixed rule"}
      </p>
      {children}
    </article>
  );
}
