"use client";
import { useState, useTransition } from "react";
import { Notice } from "@/components/ui";
import { withdrawAction } from "../../actions";

/** Asks once more before withdrawing, because it can't be undone. */
export function Withdraw({ token, adRef }: { token: string; adRef: string }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const withdraw = () => start(async () => {
    const result = await withdrawAction(token, adRef).catch(() => ({ ok: false, error: "That didn't go through. Please try again." }) as const);
    if (!result.ok) setError(result.error);
  });
  if (!asking) return <div><button className="button button-danger" onClick={() => setAsking(true)}>Withdraw this ad</button></div>;
  return (
    <div className="panel stack-tight">
      <p>Withdraw {adRef}? You can&apos;t undo this.</p>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="row">
        <button className="button button-danger" onClick={withdraw} disabled={pending} autoFocus>{pending ? "Withdrawing…" : "Yes, withdraw"}</button>
        <button className="button" onClick={() => setAsking(false)} disabled={pending}>Keep it</button>
      </div>
    </div>
  );
}
