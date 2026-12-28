"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Field, fieldProps, Notice } from "@/components/ui";
import type { DraftCheck } from "@/lib/core/checks";
import { CHANNEL_LABEL, PRODUCT_LABEL } from "@/lib/core/format";
import { CHANNELS, IMAGE_TYPES, MAX_IMAGE_BYTES, PRODUCTS, type Result } from "@/lib/core/types";
import { checkDraftAction, submitAdAction } from "./actions";
import { CheckResult } from "./check-result";

const HINT = {
  body: "Include headlines and buttons.",
  disclosures: "Fine print shown with the ad. Leave empty if there is none.",
  image: "Optional. PNG, JPEG or WebP, up to 3 MB.",
  note: "Optional. Give proof for a claim, or say why a finding is wrong.",
};
/** Changing any of these makes the last check out of date. */
const CHECKED_FIELDS = ["product", "channel", "body", "disclosures", "image"];

type Failure = Extract<Result, { ok: false }>;

export function SubmitForm() {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const results = useRef<HTMLHeadingElement>(null);
  const [busy, setBusy] = useState<"check" | "submit" | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [edits, setEdits] = useState(0);
  const [check, setCheck] = useState<{ result: DraftCheck; edits: number; run: number } | null>(null);
  const [hasImage, setHasImage] = useState(false);
  const errors = failure?.fields ?? {};

  useEffect(() => { if (check) results.current?.focus(); }, [check]);
  useEffect(() => {
    if (failure) form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [failure]);

  // The fields are uncontrolled and the form has no action, so nothing clears them between checks.
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const intent = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "submit" ? "submit" : "check";
    const data = new FormData(event.currentTarget);
    const image = data.get("image");
    if (image instanceof File && image.size > MAX_IMAGE_BYTES) {
      const message = "The image is over 3 MB. Choose a smaller one.";
      setFailure({ ok: false, error: message, fields: { image: message } });
      return;
    }
    setBusy(intent);
    setFailure(null);
    try {
      if (intent === "submit") {
        const saved = await submitAdAction(data);
        if (saved.ok) {
          router.push(`/assets/${saved.data.ref}`);
          return; // Stay busy until the next page opens, so the ad can't be sent twice.
        }
        setFailure(saved);
      } else {
        const checked = await checkDraftAction(data);
        if (checked.ok) setCheck((last) => ({ result: checked.data, edits, run: (last?.run ?? 0) + 1 }));
        else setFailure(checked);
      }
    } catch {
      setFailure({ ok: false, error: intent === "submit"
        ? "We couldn't confirm that the ad was submitted. Your text is still here. Look in All ads before you try again."
        : "The check didn't finish. Your text is still here. Try again." });
    }
    setBusy(null);
  }

  function removeImage() {
    const input = form.current?.elements.namedItem("image") as HTMLInputElement;
    input.value = "";
    input.focus();
    setHasImage(false);
    setEdits((count) => count + 1);
  }

  return (
    <div className="split">
      <form ref={form} className="panel stack" data-tour="ad-form" noValidate onSubmit={send} aria-label="Ad details"
        onChange={(event) => { if (CHECKED_FIELDS.includes((event.target as unknown as HTMLInputElement).name)) setEdits((count) => count + 1); }}>
        <Field name="title" label="Title" error={errors.title}>
          <input {...fieldProps("title", errors.title)} maxLength={140} autoComplete="off" />
        </Field>
        <div className="grid-2">
          <Field name="product" label="Product" error={errors.product}>
            <select {...fieldProps("product", errors.product)} defaultValue="">
              <option value="" disabled>Choose a product</option>
              {PRODUCTS.map((product) => <option key={product} value={product}>{PRODUCT_LABEL[product]}</option>)}
            </select>
          </Field>
          <Field name="channel" label="Channel" error={errors.channel}>
            <select {...fieldProps("channel", errors.channel)} defaultValue="">
              <option value="" disabled>Choose a channel</option>
              {/* Affiliate pages arrive through partner links. */}
              {CHANNELS.filter((channel) => channel !== "affiliate_page").map((channel) => <option key={channel} value={channel}>{CHANNEL_LABEL[channel]}</option>)}
            </select>
          </Field>
          <Field name="launchDate" label="Launch date" error={errors.launchDate}>
            <input {...fieldProps("launchDate", errors.launchDate)} type="date" />
          </Field>
        </div>
        <Field name="body" label="Ad copy" hint={HINT.body} error={errors.body}>
          <textarea {...fieldProps("body", errors.body, HINT.body)} rows={8} maxLength={20_000} />
        </Field>
        <Field name="disclosures" label="Disclosures" hint={HINT.disclosures} error={errors.disclosures}>
          <textarea {...fieldProps("disclosures", errors.disclosures, HINT.disclosures)} rows={5} maxLength={20_000} />
        </Field>
        <Field name="image" label="Image" hint={HINT.image} error={errors.image}>
          <input {...fieldProps("image", errors.image, HINT.image)} type="file" accept={IMAGE_TYPES.join(",")} onChange={(event) => setHasImage(Boolean(event.target.files?.length))} />
        </Field>
        {hasImage && <div><button type="button" className="button button-small" onClick={removeImage}>Remove image</button></div>}

        <Field name="note" label="Note for the reviewer" hint={HINT.note} error={errors.note}>
          <textarea {...fieldProps("note", errors.note, HINT.note)} rows={2} maxLength={500} />
        </Field>

        {failure && <Notice tone="error">{failure.error}</Notice>}
        <div className="row">
          {/* First in the form, so Enter checks the draft and never submits it. */}
          <button type="submit" value="check" className={`button${check ? "" : " button-primary"}`} disabled={busy !== null}>
            {busy === "check" ? "Checking…" : check ? "Check again" : "Check draft"}
          </button>
          <button type="submit" value="submit" className={`button${check ? " button-primary" : ""}`} disabled={busy !== null}>
            {busy === "submit" ? "Submitting…" : "Submit for review"}
          </button>
        </div>
        <p className="small muted">Checking saves nothing. You can submit with open findings if you disagree with them.</p>
      </form>
      <CheckResult check={check?.result ?? null} run={check?.run ?? 0} outdated={check !== null && check.edits !== edits} checking={busy === "check"} headingRef={results} />
    </div>
  );
}
