"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { currentStaff, STAFF_COOKIE } from "@/lib/core/actors";
import { AppError, toResult } from "@/lib/core/errors";
import type { Result } from "@/lib/core/types";
import { FLOW_IDS, moveTo, parseTour, placeOf, progress, startFlow, TOUR_COOKIE, waitingFor, type TourState } from "@/lib/tour";

const COOKIE = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" } as const;

async function save(state: TourState): Promise<void> {
  (await cookies()).set(TOUR_COOKIE, JSON.stringify(state), COOKIE);
}

/** Null when the tour moved, or what is still to do before it can. */
type Moved = string | null;

/** Saves the step, switches person if needed, and opens its screen. `here` is the address in the browser. */
async function open(state: TourState & { active: NonNullable<TourState["active"]> }, here: string): Promise<null> {
  const { href, staffId } = await placeOf(state.active);
  const switching = staffId !== null && staffId !== (await currentStaff()).id;
  await save(state);
  if (switching) (await cookies()).set(STAFF_COOKIE, staffId, COOKIE);
  // Staying put keeps anything typed on the page.
  if (switching || here !== href) redirect(href);
  return null;
}

export async function startTourAction(flow: string, here: string): Promise<Result<Moved>> {
  return toResult(async () => {
    const { done } = await readTour();
    return open({ done, active: await startFlow(z.enum(FLOW_IDS).parse(flow)) }, String(here));
  });
}

/** Moving forward waits until the current step is done, unless the visitor chose to skip it. */
export async function goToStepAction(step: number, here: string, skip = false): Promise<Result<Moved>> {
  return toResult(async () => {
    const state = await readTour();
    if (!state.active) throw new AppError("not_found", "This walkthrough has ended. Choose a feature to start again.");
    const waiting = step > state.active.step && !skip && await progress(state.active) === null ? await waitingFor(state.active) : null;
    if (waiting) return waiting;
    return open({ ...state, active: await moveTo(state.active, z.number().int().parse(step)) }, String(here));
  });
}

/** Returns to the feature list. Finishing waits for the last step, like any other. */
export async function endTourAction(finished: boolean, skip = false): Promise<Result<Moved>> {
  return toResult(async () => {
    const { active, done } = await readTour();
    const waiting = finished && active && !skip ? await waitingFor(active) : null;
    if (waiting) return waiting;
    await save({ active: null, done: finished && active && !done.includes(active.flow) ? [...done, active.flow] : done });
    return null;
  });
}

async function readTour(): Promise<TourState> {
  return parseTour((await cookies()).get(TOUR_COOKIE)?.value);
}
