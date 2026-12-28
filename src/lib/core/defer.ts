import { after } from "next/server";

/** Runs work after the response is sent. Outside a request (scripts, tests) it does nothing, and the caller runs the work itself. */
export function defer(work: () => Promise<void>): void {
  try {
    after(() => work().catch((error) => console.error("Background work failed", error)));
  } catch {
    // Not in a request.
  }
}
