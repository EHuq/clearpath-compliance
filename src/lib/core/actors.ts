/** Who is acting and what they may do. Owned by F1. */
import { cookies } from "next/headers";
import { AppError } from "./errors";
import type { Actor, StaffRole } from "./types";

export type StaffActor = Extract<Actor, { kind: "staff" }>;
export const SYSTEM: Actor = { kind: "system", name: "ClearPath" };
export const STAFF_COOKIE = "staff";

/** Demo staff. No passwords: evaluators switch between these in the header. */
export const STAFF: { id: string; name: string; role: StaffRole }[] = [
  { id: "maya", name: "Maya Chen", role: "marketer" },
  { id: "priya", name: "Priya Shah", role: "reviewer" },
  { id: "daniel", name: "Daniel Ortiz", role: "reviewer" },
  { id: "ruth", name: "Ruth Adler", role: "lead" },
];

export type Permission =
  | "asset.submit" | "asset.revise" | "asset.withdraw"
  | "finding.decide" | "asset.decide" | "asset.edit" | "asset.assign" | "check.retry"
  | "rate.edit" | "partner.manage" | "audit.view";

/** The full permission table. A lead may do everything, including for affiliates and on their own ads. plan/workflows.md shows it as a grid. */
export const PERMISSIONS: Record<StaffRole | "partner", Permission[]> = {
  marketer: ["asset.submit", "asset.revise", "asset.withdraw", "audit.view"],
  reviewer: ["finding.decide", "asset.decide", "asset.edit", "asset.assign", "check.retry", "audit.view"],
  lead: ["asset.submit", "asset.revise", "asset.withdraw", "finding.decide", "asset.decide", "asset.edit", "asset.assign", "check.retry", "rate.edit", "partner.manage", "audit.view"],
  partner: ["asset.submit", "asset.revise", "asset.withdraw"],
};

/** Reads the `staff` cookie. Falls back to Priya (reviewer) when missing or unknown, so the first page is the queue. */
export async function currentStaff(): Promise<StaffActor> {
  const id = (await cookies()).get(STAFF_COOKIE)?.value;
  const person = STAFF.find((staff) => staff.id === id) ?? STAFF.find((staff) => staff.id === "priya")!;
  return { kind: "staff", ...person };
}

/** The label stored in the audit trail. */
export function actorRole(actor: Actor): StaffRole | "partner" | "system" {
  return actor.kind === "staff" ? actor.role : actor.kind;
}

/** For hiding controls. The server still calls assertCan. */
export function can(actor: Actor, permission: Permission): boolean {
  const role = actorRole(actor);
  return role !== "system" && PERMISSIONS[role].includes(permission);
}

/** Throws AppError("forbidden") unless the actor holds the permission. The system actor holds none. Every domain function that writes calls this first. */
export function assertCan(actor: Actor, permission: Permission): void {
  if (!can(actor, permission)) throw new AppError("forbidden", "Your role can't do this. Switch roles in the header.");
}
