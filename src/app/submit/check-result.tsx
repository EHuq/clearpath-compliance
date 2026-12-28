import type { RefObject } from "react";
import { Empty, FindingItem, Notice } from "@/components/ui";
import type { DraftCheck } from "@/lib/core/checks";
import { SEVERITY_LABEL } from "@/lib/core/format";
import { SEVERITIES } from "@/lib/core/types";

/** What the last draft check found. */
export function CheckResult({ check, run, outdated, checking, headingRef }: { check: DraftCheck | null; /** How many checks have finished. */ run: number; outdated: boolean; checking: boolean; headingRef: RefObject<HTMLHeadingElement | null> }) {
  if (!check) {
    return (
      <section aria-live="polite">
        <Empty title={checking ? "Checking your draft" : "No check yet"}>
          {checking ? "This can take up to a minute." : "Check the draft to see likely problems and how to fix them before a reviewer does."}
        </Empty>
      </section>
    );
  }
  const { findings } = check;
  const counts = SEVERITIES.map((severity) => ({ severity, count: findings.filter((finding) => finding.severity === severity).length })).filter(({ count }) => count > 0);
  return (
    <section className="stack" aria-label="Check results" data-tour="check-result" data-tour-run={run}>
      <div className="stack-tight">
        <h2 ref={headingRef} tabIndex={-1}>{findings.length === 0 ? "No problems found" : `${findings.length} ${findings.length === 1 ? "finding" : "findings"}`}</h2>
        <p className="muted">
          {findings.length === 0 ? "A reviewer still makes the decision." : counts.map(({ severity, count }) => `${count} ${SEVERITY_LABEL[severity].toLowerCase()}`).join(", ")}
        </p>
      </div>
      {checking ? <Notice>Checking again. This can take up to a minute.</Notice>
        : outdated && <Notice tone="warn">You changed the ad after this check. Check again to update the findings.</Notice>}
      {check.status === "rules_only" && <Notice tone="warn"><strong>Rules only.</strong> {check.note}</Notice>}
      {findings.map((finding) => <FindingItem key={`${finding.ruleId}|${finding.location}|${finding.quote}`} finding={finding} />)}
    </section>
  );
}
