"use client";
import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Blocks, Field, fieldProps, Notice } from "@/components/ui";
import { getRule } from "@/lib/core/catalogue";
import { runRules } from "@/lib/checks/rules";
import type { CheckInput, Version } from "@/lib/core/types";
import { editAction } from "./actions";
import { useSend } from "./use-send";

const Editing = createContext<{ editing: boolean; edit: (on: boolean) => void; saved: () => void }>({ editing: false, edit: () => {}, saved: () => {} });
/** Whether the ad on screen has unsaved edits open. The decision waits for them. */
export const useEditing = () => useContext(Editing);

/** Remembers which version is being edited, so the form closes when the edited version arrives. Then shows what changed. */
export function EditingProvider({ versionId, children }: { versionId: number; children: ReactNode }) {
  const [open, setOpen] = useState<number | null>(null);
  const savedFrom = useRef<number | null>(null);
  useEffect(() => {
    if (savedFrom.current === null || savedFrom.current === versionId) return;
    savedFrom.current = null;
    const changes = document.querySelector<HTMLElement>("[data-changes]");
    changes?.scrollIntoView({ block: "start" });
    changes?.focus({ preventScroll: true });
  }, [versionId]);
  return <Editing value={{ editing: open === versionId, edit: (on) => setOpen(on ? versionId : null), saved: () => { savedFrom.current = versionId; } }}>{children}</Editing>;
}

export function EditButton() {
  const { editing, edit } = useEditing();
  return editing ? null : <button type="button" className="button button-small" data-tour="edit" onClick={() => edit(true)}>Edit this ad</button>;
}

/** The ad's text, or a form to change it. The fixed rules run again on every keystroke. */
export function EditableText({ assetId, version, check, submitter, children }: {
  assetId: number; version: Pick<Version, "id" | "number" | "body" | "disclosures">; check: Omit<CheckInput, "body" | "disclosures" | "image">; submitter: string; children: ReactNode;
}) {
  const { editing } = useEditing();
  return editing ? <EditForm assetId={assetId} version={version} check={check} submitter={submitter} /> : children;
}

function EditForm({ assetId, version, check, submitter }: Omit<Parameters<typeof EditableText>[0], "children">) {
  const { edit, saved } = useEditing();
  const { pending, failure, send } = useSend();
  const [body, setBody] = useState(version.body);
  const [disclosures, setDisclosures] = useState(version.disclosures);
  const [changeNote, setChangeNote] = useState("");
  const errors = failure?.fields ?? {};
  const left = runRules({ ...check, body, disclosures });
  const unchanged = body.trim() === version.body && disclosures.trim() === version.disclosures;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    saved();
    send(() => editAction(assetId, version.id, { body, disclosures, changeNote }));
  };
  return (
    <form className="stack" onSubmit={submit} aria-label={`Edit version ${version.number}`}>
      <Field name="edit-body" label="Ad copy" error={errors.body}><textarea {...fieldProps("edit-body", errors.body)} autoFocus required maxLength={20000} value={body} onChange={(event) => setBody(event.target.value)} /></Field>
      <Field name="edit-disclosures" label="Disclosures" error={errors.disclosures}><textarea {...fieldProps("edit-disclosures", errors.disclosures)} maxLength={20000} value={disclosures} onChange={(event) => setDisclosures(event.target.value)} /></Field>
      <div className="stack-tight" role="status">
        <p className="row"><span className="label">{left.length === 0 ? "The fixed rules find no problems." : `The fixed rules still find ${left.length} ${left.length === 1 ? "problem" : "problems"}:`}</span></p>
        {left.map((finding) => (
          <p key={`${finding.ruleId}|${finding.location}|${finding.quote}`} className="small">
            <Blocks tones={[finding.severity]} /> {getRule(finding.ruleId).name}{finding.quote && <>: <q>{finding.quote}</q></>}
          </p>
        ))}
        <p className="small muted">This updates as you type. The AI check runs when you save.</p>
      </div>
      <Field name="edit-note" label={`Note for ${submitter}`} hint="Optional. They can see the changed words." error={errors.changeNote}><input {...fieldProps("edit-note", errors.changeNote, "hint")} maxLength={500} value={changeNote} onChange={(event) => setChangeNote(event.target.value)} /></Field>
      {failure && <Notice tone="error">{failure.error}</Notice>}
      <div className="row">
        <button className="button button-primary" disabled={pending || unchanged}>{pending ? "Saving…" : "Save and check"}</button>
        <button type="button" className="button" disabled={pending} onClick={() => edit(false)}>Cancel</button>
      </div>
    </form>
  );
}
