/** Expected failures. Owned by F1. Anything else is a bug and reaches the error page. */
import { ZodError } from "zod";
import type { Result } from "./types";

export type AppErrorCode =
  | "forbidden"    // this role may not do this
  | "not_found"    // missing, or not visible to this partner
  | "invalid"      // bad input
  | "wrong_status" // e.g. approving a withdrawn ad
  | "stale"        // a newer version exists than the one on screen
  | "blocked";     // approval rules are not met

export class AppError extends Error {
  constructor(public code: AppErrorCode, message: string, public fields?: Record<string, string>) {
    super(message);
    this.name = "AppError";
  }
}

/**
 * Wraps the body of a server action.
 * - AppError and ZodError become { ok: false } with a message a person can act on.
 * - Zod issues also fill `fields`, keyed by form field name.
 * - Next.js redirect and notFound signals, and unknown errors, are rethrown.
 */
export async function toResult<T>(work: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await work() };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: error.message, fields: error.fields };
    if (error instanceof ZodError) {
      const fields: Record<string, string> = {};
      for (const issue of error.issues) fields[String(issue.path[0] ?? "form")] ??= issue.message;
      return { ok: false, error: "Check the highlighted fields.", fields };
    }
    throw error;
  }
}
