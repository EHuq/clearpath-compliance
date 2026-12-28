"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { Field, fieldProps, FindingItem, Notice } from "@/components/ui";
import type { DraftCheck } from "@/lib/core/checks";
import { PRODUCT_LABEL } from "@/lib/core/format";
import { MAX_IMAGE_BYTES, type Result } from "@/lib/core/types";
import { checkDraftAction, reviseAction, submitAction } from "./actions";

interface Revising { ref: string; versionId: number; body: string; disclosures: string; hasImage: boolean }
const FAILED = { ok: false, error: "That didn't go through. Your text is still here, so please try again." } as const;
const TOO_BIG = "The image is over 3 MB. Choose a smaller one.";

/** Submits a new ad, or the next version of one when `revising` is set. */
export function AdForm({ token, revising }: { token: string; revising?: Revising }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [action, setAction] = useState<"check" | "send">("check");
  const [failure, setFailure] = useState<Extract<Result, { ok: false }> | null>(null);
  const [check, setCheck] = useState<{ result: DraftCheck; edited: boolean } | null>(null);

  // Handled here rather than with a form action, because React clears the fields after an action.
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const element = event.currentTarget;
    const form = new FormData(element);
    const checking = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === "check";
    const fail = (result: Extract<Result, { ok: false }>) => {
      setFailure(result);
      const first = Object.keys(result.fields ?? {})[0];
      if (first) element.querySelector<HTMLElement>(`#${first}`)?.focus();
    };
    const image = form.get("image");
    if (image instanceof File && image.size > MAX_IMAGE_BYTES) return fail({ ok: false, error: TOO_BIG, fields: { image: TOO_BIG } });

    setAction(checking ? "check" : "send");
    setFailure(null);
    start(async () => {
      if (checking) {
        const result = await checkDraftAction(token, revising?.ref ?? null, form).catch(() => FAILED);
        if (result.ok) setCheck({ result: result.data, edited: false });
        else fail(result);
        return;
      }
      const result = await (revising ? reviseAction(token, revising.ref, revising.versionId, form) : submitAction(token, form)).catch(() => FAILED);
      if (result.ok) router.push(`/p/${token}/ads/${result.data.ref}?sent=1`);
      else fail(result);
    });
  }

  const errors = failure?.fields ?? {};
  const disclosuresHint = "The small print shown with the ad.";
  const noteHint = "Give proof for a claim, or say why a finding is wrong.";
  const imageHint = "PNG, JPEG or WebP, up to 3 MB.";
  return (
    <div className="split">
      <form className="panel stack" onSubmit={onSubmit} onChange={() => setCheck((last) => last && { ...last, edited: true })} noValidate>
        <Notice tone="warn">Demo: use invented ads only. The text may be sent to a free AI service.</Notice>
        {!revising && (
          <>
            <Field name="title" label="Title" error={errors.title}><input {...fieldProps("title", errors.title)} maxLength={140} /></Field>
            <div className="grid-2">
              <Field name="product" label="Product" error={errors.product}>
                <select {...fieldProps("product", errors.product)}>
                  {Object.entries(PRODUCT_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </Field>
              <Field name="launchDate" label="Launch date" error={errors.launchDate}><input type="date" {...fieldProps("launchDate", errors.launchDate)} /></Field>
            </div>
          </>
        )}
        <Field name="body" label="Ad copy" error={errors.body}><textarea {...fieldProps("body", errors.body)} rows={8} maxLength={20_000} defaultValue={revising?.body} /></Field>
        <Field name="disclosures" label="Disclosures" hint={disclosuresHint} error={errors.disclosures}>
          <textarea {...fieldProps("disclosures", errors.disclosures, disclosuresHint)} rows={4} maxLength={20_000} defaultValue={revising?.disclosures} />
        </Field>
        <Field name="image" label={revising?.hasImage ? "Replace the image (optional)" : "Image (optional)"} hint={imageHint} error={errors.image}>
          <input type="file" accept="image/png,image/jpeg,image/webp" {...fieldProps("image", errors.image, imageHint)} />
        </Field>
        {revising?.hasImage && <label className="row"><input type="checkbox" name="keepImage" defaultChecked /> Keep the current image if I don&apos;t choose a new one</label>}
        {revising && <Field name="changeNote" label="What did you change?" error={errors.changeNote}><input {...fieldProps("changeNote", errors.changeNote)} maxLength={500} /></Field>}
        {!revising && (
          <Field name="note" label="Note for the reviewer (optional)" hint={noteHint} error={errors.note}>
            <textarea {...fieldProps("note", errors.note, noteHint)} rows={2} maxLength={500} />
          </Field>
        )}
        {failure && <Notice tone="error">{failure.error}</Notice>}
        <div className="row">
          {/* First in the form, so pressing Enter checks and never submits by accident. */}
          <button className="button" value="check" disabled={pending}>{pending && action === "check" ? "Checking…" : "Check draft"}</button>
          <button className="button button-primary" value="send" disabled={pending}>{pending && action === "send" ? "Sending…" : revising ? "Send new version" : "Submit for review"}</button>
        </div>
      </form>
      <section className="stack" aria-label="Draft check" aria-live="polite">
        {!check ? <div className="empty"><h2>Check before you send</h2><p className="muted">We list likely problems and how to fix them. Nothing is saved.</p></div> : <CheckResult {...check} />}
      </section>
    </div>
  );
}

function CheckResult({ result: { status, note, findings }, edited }: { result: DraftCheck; edited: boolean }) {
  return (
    <>
      <h2>{findings.length === 0 ? (status === "complete" ? "No problems found" : "The fixed rules found no problems") : `${findings.length} ${findings.length === 1 ? "problem" : "problems"} to look at`}</h2>
      {edited && <Notice tone="warn">You have edited the ad since this check. Check again to update it.</Notice>}
      {status === "rules_only" && <Notice tone="warn"><strong>Rules only.</strong> {note ?? "The AI check did not run."}</Notice>}
      <p className="muted">A ClearPath reviewer still makes the final decision. You can submit with problems open if you disagree.</p>
      {findings.map((finding, index) => <FindingItem key={index} finding={finding} />)}
    </>
  );
}
