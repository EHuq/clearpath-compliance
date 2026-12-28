"use client";
import { useActionState, useState, useTransition } from "react";
import { Field, fieldProps, Notice } from "@/components/ui";
import { SubmitButton } from "@/components/ui/submit-button";
import type { Result } from "@/lib/core/types";
import { addPartnerAction, replaceLinkAction, showLinkAction } from "./actions";

/** The private link with copy and open buttons. Shown only after someone acts, so the browser address is known. */
function PrivateLink({ path, name }: { path: string; name: string }) {
  const [copied, setCopied] = useState<string>();
  const url = `${window.location.origin}${path}`;
  const copy = () => navigator.clipboard.writeText(url).then(() => setCopied("Copied"), () => setCopied("Select the link and copy it"));
  return (
    <div className="stack-tight" data-tour="partner-link">
      <input className="input small" readOnly value={url} aria-label={`Private link for ${name}`} onFocus={(event) => event.target.select()} />
      <div className="row">
        <button type="button" className="button button-small" onClick={copy}>Copy link</button>
        <a className="button button-small" href={path} target="_blank" rel="noreferrer">Open portal</a>
        <span className="small muted" role="status">{copied}</span>
      </div>
    </div>
  );
}

export function LinkControls({ id, name }: { id: number; name: string }) {
  const [path, setPath] = useState<string>();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const run = (work: (id: number) => Promise<Result<string>>) => start(async () => {
    setError(undefined);
    const result = await work(id).catch(() => ({ ok: false, error: "That didn't go through. Please try again." }) as const);
    if (!result.ok) return setError(result.error);
    setPath(result.data);
    setAsking(false);
  });
  return (
    <div className="stack-tight" style={{ minWidth: 260 }}>
      {path && <PrivateLink key={path} path={path} name={name} />}
      {asking ? (
        <>
          <p className="small">Replace the link? The old one stops working at once.</p>
          <div className="row">
            <button className="button button-small button-danger" disabled={pending} onClick={() => run(replaceLinkAction)} autoFocus>{pending ? "Replacing…" : "Yes, replace"}</button>
            <button className="button button-small" disabled={pending} onClick={() => setAsking(false)}>Keep it</button>
          </div>
        </>
      ) : (
        <div className="row">
          {!path && <button className="button button-small" disabled={pending} onClick={() => run(showLinkAction)} aria-label={`Show link for ${name}`}>Show link</button>}
          <button className="button button-small" disabled={pending} onClick={() => setAsking(true)} aria-label={`Replace link for ${name}`}>Replace link</button>
        </div>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}

export function AddPartner() {
  const [values, setValues] = useState({ name: "", contactEmail: "" });
  const [result, action] = useActionState(async (last: Result<{ name: string; path: string }> | null, form: FormData): Promise<Result<{ name: string; path: string }>> => {
    const next: Result<{ name: string; path: string }> = await addPartnerAction(last, form).catch(() => ({ ok: false, error: "That didn't go through. Please try again." }));
    if (next.ok) setValues({ name: "", contactEmail: "" });
    return next;
  }, null);
  const errors: Record<string, string> = (result && !result.ok && result.fields) || {};
  const set = (key: keyof typeof values) => ({ value: values[key], onChange: (event: { target: HTMLInputElement }) => setValues({ ...values, [key]: event.target.value }) });
  return (
    <form action={action} className="panel stack" noValidate>
      <h2>Add a partner</h2>
      <div className="grid-2">
        <Field name="name" label="Name" error={errors.name}><input {...fieldProps("name", errors.name)} {...set("name")} maxLength={100} /></Field>
        <Field name="contactEmail" label="Contact email" error={errors.contactEmail}><input type="email" {...fieldProps("contactEmail", errors.contactEmail)} {...set("contactEmail")} maxLength={200} /></Field>
      </div>
      {result && !result.ok && <Notice tone="error">{result.error}</Notice>}
      {result?.ok && <Notice tone="good">{result.data.name} was added. Send them this private link.<PrivateLink path={result.data.path} name={result.data.name} /></Notice>}
      <div><SubmitButton busy="Adding…">Add partner</SubmitButton></div>
    </form>
  );
}
