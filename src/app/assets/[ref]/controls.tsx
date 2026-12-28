"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Field, fieldProps, Notice } from "@/components/ui";
import type { ApprovalState } from "@/lib/review";
import type { Finding, Result } from "@/lib/core/types";
import { approveAction, decideFindingAction, requestChangesAction, retryCheckAction, withdrawAction, type Choice } from "./actions";
import { useEditing } from "./editing";
import styles from "./review.module.css";
import { useSend } from "./use-send";

/** Accept, dismiss with a reason, or undo. */
export function FindingControls({ finding }: { finding: Pick<Finding, "id" | "decision" | "prior"> }) {
  const { pending, failure, send } = useSend();
  const [dismissing, setDismissing] = useState(false);
  const [reason, setReason] = useState("");
  const group = useRef<HTMLDivElement>(null);
  const acted = useRef(false);
  const field = `reason-${finding.id}`;

  // The pressed button disappears after a decision, so move focus to its replacement.
  useEffect(() => {
    if (acted.current) group.current?.querySelector("button")?.focus();
    acted.current = false;
  }, [finding.decision]);

  const decide = (choice: Choice) => {
    acted.current = true;
    send(() => decideFindingAction(finding.id, choice), () => setDismissing(false));
  };

  return (
    <div ref={group} className="stack-tight">
      {finding.decision !== "open" ? (
        <div className="row"><button type="button" className="button button-small" disabled={pending} onClick={() => decide({ decision: "open" })}>{pending ? "Saving…" : "Undo"}</button></div>
      ) : dismissing ? (
        <form className="stack-tight" onSubmit={(event) => { event.preventDefault(); decide({ decision: "dismissed", reason }); }}>
          <Field name={field} label="Why is this not a problem?" error={failure?.fields?.reason}>
            <input {...fieldProps(field, failure?.fields?.reason)} autoFocus maxLength={2000} value={reason} onChange={(event) => setReason(event.target.value)} />
          </Field>
          <div className="row">
            <button className="button button-small button-primary" disabled={pending}>{pending ? "Saving…" : "Dismiss finding"}</button>
            <button type="button" className="button button-small" disabled={pending} onClick={() => setDismissing(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="row">
          <button type="button" className="button button-small" disabled={pending} onClick={() => decide({ decision: "accepted" })}>{pending ? "Saving…" : "Accept: must be fixed"}</button>
          <button type="button" className="button button-small" disabled={pending} onClick={() => setDismissing(true)}>Dismiss…</button>
          {finding.prior && <button type="button" className="button button-small" disabled={pending} onClick={() => { setReason(finding.prior!.reason); setDismissing(true); }}>Reuse earlier reason…</button>}
        </div>
      )}
      {failure && !failure.fields?.reason && <Notice tone="error">{failure.error}</Notice>}
    </div>
  );
}

/** Approve or send back, then open the next ad. */
export function DecisionPanel({ assetId, assetRef, versionId, ownAd, ownEdits, state }: { assetId: number; assetRef: string; versionId: number; ownAd: boolean; ownEdits: boolean; state: ApprovalState }) {
  const router = useRouter();
  const { pending, failure, send } = useSend();
  const { editing } = useEditing();
  const [note, setNote] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const open = (next: string | null) => router.push(`/assets/${next ?? assetRef}?decided=${assetRef}`);
  const decide = (work: () => Promise<Result<string | null>>) => send(work, open);
  const waiting = editing ? ["Save or cancel your edits."] : [...state.blockers, ...(state.canApprove && state.needsAiAcknowledgement && !acknowledged ? ["Tick the box to approve without the AI check."] : [])];

  return (
    <section className={styles.decision} aria-labelledby="decision-title" data-tour="decision">
      <h2 id="decision-title" className="spoken">Decision</h2>
      {waiting.length > 0 && <p id="approve-blockers" className="small"><span className="label">Before you can approve:</span> {waiting.join(" ")}</p>}
      {ownAd && <p className="small">You sent this ad yourself. If you approve it, the audit trail will say so.</p>}
      {ownEdits && <p className="small">This version has your edits. If you approve it, the audit trail will say so.</p>}
      {state.needsAiAcknowledgement && (
        <label className="row small"><input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} /> I reviewed this without the AI check</label>
      )}
      {failure && !failure.fields?.note && <Notice tone="error">{failure.error}</Notice>}
      <div className={styles.act}>
        <div className="field">
          <textarea {...fieldProps("note", failure?.fields?.note)} aria-label="Note to the submitter" placeholder="Note to the submitter" maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} />
          {failure?.fields?.note && <span className="error" id="note-error">{failure.fields.note}</span>}
        </div>
        <button type="button" className="button" disabled={pending || editing} onClick={() => decide(() => requestChangesAction(assetId, versionId, note))}>Request changes</button>
        <button type="button" className="button button-primary" disabled={pending || waiting.length > 0} aria-describedby={waiting.length > 0 ? "approve-blockers" : undefined}
          onClick={() => decide(() => approveAction(assetId, versionId, { note, acknowledgeNoAi: acknowledged }))}>{pending ? "Saving…" : "Approve"}</button>
      </div>
    </section>
  );
}

/** Reloads the page's data while the AI check runs. Text being typed is kept. */
export function RefreshWhileRunning() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 4_000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}

export function RetryCheck({ versionId }: { versionId: number }) {
  const { pending, failure, send } = useSend();
  return (
    <div className="stack-tight">
      <div><button type="button" className="button button-small" disabled={pending} onClick={() => send(() => retryCheckAction(versionId))}>{pending ? "Starting…" : "Run the AI check again"}</button></div>
      {failure && <Notice tone="error">{failure.error}</Notice>}
    </div>
  );
}

/** Closes an ad that is no longer needed. Asks once more first, because it cannot be undone. */
export function Withdraw({ assetId }: { assetId: number }) {
  const { pending, failure, send } = useSend();
  const [asking, setAsking] = useState(false);
  return (
    <div className="stack-tight">
      {asking ? (
        <div className="row">
          <span>Withdraw this ad? This can&apos;t be undone.</span>
          <button type="button" className="button button-small button-danger" autoFocus disabled={pending} onClick={() => send(() => withdrawAction(assetId))}>{pending ? "Withdrawing…" : "Yes, withdraw"}</button>
          <button type="button" className="button button-small" disabled={pending} onClick={() => setAsking(false)}>Keep it</button>
        </div>
      ) : <div><button type="button" className="button button-small button-plain" onClick={() => setAsking(true)}>Withdraw this ad</button></div>}
      {failure && <Notice tone="error">{failure.error}</Notice>}
    </div>
  );
}
