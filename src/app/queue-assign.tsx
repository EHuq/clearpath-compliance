"use client";
import { useState, useTransition } from "react";
import { assignAction } from "./queue-actions";

/** Chooses who reviews an ad. Nothing is saved until Save, so moving through the list with the keyboard is safe. */
export function AssignControl({ assetId, adRef, assignedTo, meId, people }: { assetId: number; adRef: string; assignedTo: string | null; meId: string; people: { id: string; name: string }[] }) {
  const saved = assignedTo ?? "";
  const [choice, setChoice] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save(staffId: string) {
    setError(null);
    startTransition(async () => {
      try {
        const result = await assignAction(assetId, staffId);
        if (!result.ok) setError(result.error);
      } catch {
        setError("That wasn't saved. Try again.");
      }
    });
  }

  return (
    <div className="stack-tight">
      <div className="row" style={{ flexWrap: "nowrap", whiteSpace: "nowrap" }}>
        <select className="input" style={{ width: "auto" }} aria-label={`Reviewer for ${adRef}`} value={choice} disabled={pending} onChange={(event) => setChoice(event.target.value)}>
          <option value="">Unassigned</option>
          {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select>
        {choice !== saved
          ? <button type="button" className="button button-small button-primary" disabled={pending} onClick={() => save(choice)}>{pending ? "Saving…" : "Save"}</button>
          : saved === "" && <button type="button" className="button button-small button-plain" aria-label={`Assign ${adRef} to me`} disabled={pending} onClick={() => { setChoice(meId); save(meId); }}>Assign to me</button>}
      </div>
      {error && <span className="small" role="alert" style={{ color: "var(--sepia)" }}>{error}</span>}
    </div>
  );
}
