"use server";
import { revalidatePath } from "next/cache";
import { currentStaff } from "@/lib/core/actors";
import { toResult } from "@/lib/core/errors";
import type { Result } from "@/lib/core/types";
import { assign } from "@/lib/queue";

/** Assigns an ad, from the list or from the ad itself. An empty staff value clears the assignment. */
export async function assignAction(assetId: number, staffId: string): Promise<Result> {
  return toResult(async () => {
    await assign(assetId, staffId || null, await currentStaff());
    revalidatePath("/", "layout");
    return undefined;
  });
}
