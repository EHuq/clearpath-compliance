"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { Field, fieldProps, Notice } from "@/components/ui";
import { SubmitButton } from "@/components/ui/submit-button";
import { changeRateAction } from "../actions";

const PERCENTS_HINT = "Every percentage an ad may state for this rate. Separate them with commas.";
const DISPLAY_HINT = "Shown to submitters as the fix.";

export function RateForm({ rate, liveCount }: { rate: { id: string; percents: number[]; display: string }; liveCount: number }) {
  const [result, action] = useActionState(changeRateAction.bind(null, rate.id), null);
  // Controlled, so a refused change keeps its text.
  const [percents, setPercents] = useState(rate.percents.join(", "));
  const [display, setDisplay] = useState(rate.display);
  const errors = result && !result.ok ? result.fields : undefined;
  return (
    <form action={action} className="panel stack" data-tour="rate-form">
      <h2>New rate</h2>
      {result && !result.ok && <Notice tone="error">{result.error}</Notice>}
      <Field name="percents" label="Percentages" hint={PERCENTS_HINT} error={errors?.percents}>
        <input {...fieldProps("percents", errors?.percents, PERCENTS_HINT)} value={percents} onChange={(event) => setPercents(event.target.value)} autoComplete="off" required />
      </Field>
      <Field name="display" label="Approved wording" hint={DISPLAY_HINT} error={errors?.display}>
        <input {...fieldProps("display", errors?.display, DISPLAY_HINT)} value={display} onChange={(event) => setDisplay(event.target.value)} maxLength={200} autoComplete="off" required />
      </Field>
      <div className="row">
        <SubmitButton>{liveCount === 0 ? "Change rate" : `Change rate and reopen ${liveCount} ${liveCount === 1 ? "ad" : "ads"}`}</SubmitButton>
        <Link href="/rates" className="button">Cancel</Link>
      </div>
    </form>
  );
}
