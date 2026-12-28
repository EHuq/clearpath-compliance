import { cookies } from "next/headers";
import { parseTour, progress, TOUR_COOKIE } from "@/lib/tour";

/** Tells the tour panel whether the visitor has finished the current step. It reads only, and never moves the tour. */
export async function GET(): Promise<Response> {
  const { active } = parseTour((await cookies()).get(TOUR_COOKIE)?.value);
  return Response.json({ step: active?.step ?? null, to: active && await progress(active) }, { headers: { "Cache-Control": "no-store" } });
}
