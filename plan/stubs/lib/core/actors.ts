/** Who is acting and what they may do. Owned by F1. */
import type { Actor, StaffRole } from "./types";

/** Demo staff. No passwords: evaluators switch between these in the header. */
export const STAFF: { id: string; name: string; role: StaffRole }[] = [
  { id: "maya", name: "Maya Chen", role: "marketer" },
  { id: "priya", name: "Priya Shah", role: "reviewer" },
  { id: "daniel", name: "Daniel Ortiz", role: "reviewer" },
  { id: "ruth", name: "Ruth Adler", role: "lead" },
];

export type Permission =
  | "asset.submit" | "asset.revise" | "asset.withdraw"
  | "finding.decide" | "asset.decide" | "asset.assign" | "check.retry"
  | "rate.edit" | "partner.manage" | "audit.view";

/** The full permission table. plan/workflows.md shows it as a grid. */
export const PERMISSIONS: Record<StaffRole | "partner", Permission[]> = {
  marketer: ["asset.submit", "asset.revise", "asset.withdraw", "audit.view"],
  reviewer: ["finding.decide", "asset.decide", "asset.assign", "check.retry", "audit.view"],
  lead: ["asset.submit", "asset.revise", "asset.withdraw", "finding.decide", "asset.decide", "asset.assign", "check.retry", "rate.edit", "partner.manage", "audit.view"],
  partner: ["asset.submit", "asset.revise", "asset.withdraw"],
};

/** Reads the `staff` cookie. Falls back to Priya (reviewer) when missing or unknown, so the first page is the queue. */
export async function currentStaff(): Promise<Extract<Actor, { kind: "staff" }>> { throw new Error("F1"); }

/** Throws AppError("forbidden") unless the actor holds the permission. The system actor holds none. Every domain function that writes calls this first. */
export function assertCan(actor: Actor, permission: Permission): void { throw new Error("F1"); }
