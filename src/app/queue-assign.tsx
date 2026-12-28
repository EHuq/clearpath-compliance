"use client";
import { useState, useTransition } from "react";
import { assignAction } from "./queue-actions";

function useAssign(assetId: number) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const save = (staffId: string) => {
    setError(null);
    startTransition(async () => {
      try {
        const result = await assignAction(assetId, staffId);
        if (!result.ok) setError(result.error);
      } catch {
        setError("That wasn't saved. Try again.");
      }
    });
  };
  return { save, pending, error: error && <span className="small" role="alert" style={{ color: "var(--sepia)" }}>{error}</span> };
}

/** Chooses who reviews an ad. Nothing is saved until Save, so moving through the list with the keyboard is safe. */
export function AssignControl({ assetId, adRef, assignedTo, people }: { assetId: number; adRef: string; assignedTo: string | null; people: { id: string; name: string }[] }) {
  const saved = assignedTo ?? "";
  const [choice, setChoice] = useState(saved);
  const { save, pending, error } = useAssign(assetId);
  return (
    <div className="stack-tight">
      <div className="row">
        <select className="input input-small" aria-label={`Reviewer for ${adRef}`} value={choice} disabled={pending} onChange={(event) => setChoice(event.target.value)}>
          <option value="">Unassigned</option>
          {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select>
        {choice !== saved && <button type="button" className="button button-small button-primary" disabled={pending} onClick={() => save(choice)}>{pending ? "Saving…" : "Save"}</button>}
      </div>
      {error}
    </div>
  );
}

/** Takes an unassigned ad from the list. */
export function AssignToMe({ assetId, adRef, meId }: { assetId: number; adRef: string; meId: string }) {
  const { save, pending, error } = useAssign(assetId);
  return (
    <span>
      <button type="button" className="button button-small button-plain" aria-label={`Assign ${adRef} to me`} disabled={pending} onClick={() => save(meId)}>{pending ? "Saving…" : "Assign to me"}</button>
      {error}
    </span>
  );
}
