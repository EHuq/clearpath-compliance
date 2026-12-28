"use client";
import { useState, type FormEvent } from "react";
import { Field, fieldProps, Notice } from "@/components/ui";
import { MAX_IMAGE_BYTES, type Version } from "@/lib/core/types";
import { reviseAction } from "./actions";
import { useSend } from "./use-send";

/** Edits the latest version and sends it back for review. */
export function ReviseForm({ assetId, version }: { assetId: number; version: Pick<Version, "id" | "number" | "body" | "disclosures" | "hasImage"> }) {
  const { pending, failure, send } = useSend();
  const [imageError, setImageError] = useState<string>();
  const errors = failure?.fields ?? {};
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const image = form.get("image");
    // Larger uploads are refused before our own check can explain why.
    if (image instanceof File && image.size > MAX_IMAGE_BYTES) return setImageError("The image is over 3 MB. Choose a smaller one.");
    setImageError(undefined);
    send(() => reviseAction(assetId, version.id, form));
  };
  const image = imageError ?? errors.image;

  return (
    <form className="panel stack" data-tour="revise" onSubmit={submit}>
      <div className="stack-tight">
        <h2>Revise this ad</h2>
        <p className="small muted">Demo: use invented ads only.</p>
      </div>
      <Field name="body" label="Ad copy" error={errors.body}><textarea {...fieldProps("body", errors.body)} required maxLength={20000} defaultValue={version.body} /></Field>
      <Field name="disclosures" label="Disclosures" error={errors.disclosures}><textarea {...fieldProps("disclosures", errors.disclosures)} maxLength={20000} defaultValue={version.disclosures} /></Field>
      {version.hasImage && <label className="row"><input type="checkbox" name="keepImage" defaultChecked /> Keep the current image if I don&apos;t choose a new one</label>}
      <Field name="image" label={version.hasImage ? "New image" : "Image"} hint="Optional. PNG, JPEG or WebP, up to 3 MB." error={image}>
        <input {...fieldProps("image", image, "hint")} type="file" accept="image/png,image/jpeg,image/webp" />
      </Field>
      <Field name="changeNote" label="What did you change?" error={errors.changeNote}><input {...fieldProps("changeNote", errors.changeNote)} required minLength={3} maxLength={500} /></Field>
      {failure && <Notice tone="error">{failure.error}</Notice>}
      <div><button className="button button-primary" disabled={pending}>{pending ? "Sending…" : `Submit version ${version.number + 1}`}</button></div>
    </form>
  );
}
