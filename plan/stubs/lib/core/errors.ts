/** Expected failures. Owned by F1. Anything else is a bug and reaches the error page. */
import type { Result } from "./types";

export type AppErrorCode =
  | "forbidden"    // this role may not do this
  | "not_found"    // missing, or not visible to this partner
  | "invalid"      // bad input
  | "wrong_status" // e.g. approving a withdrawn ad
  | "stale"        // a newer version exists than the one on screen
  | "blocked";     // approval rules are not met

export class AppError extends Error {
  constructor(public code: AppErrorCode, message: string, public fields?: Record<string, string>) { super(message); }
}

/**
 * Wraps the body of a server action.
 * - AppError and ZodError become { ok: false } with a message a person can act on.
 * - Zod issues also fill `fields`, keyed by form field name.
 * - Next.js redirect and notFound signals, and unknown errors, are rethrown.
 */
export async function toResult<T>(work: () => Promise<T>): Promise<Result<T>> { throw new Error("F1"); }
