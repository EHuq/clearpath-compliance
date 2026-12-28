"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentStaff } from "@/lib/core/actors";
import { toResult } from "@/lib/core/errors";
import type { Result } from "@/lib/core/types";
import { changeRate } from "@/lib/rates";

export async function changeRateAction(rateId: string, _previous: Result | null, form: FormData): Promise<Result> {
  const result = await toResult(async () => {
    const percents = String(form.get("percents") ?? "").split(/[,\s]+/).map((part) => part.replace(/%$/, "")).filter(Boolean).map(Number);
    return changeRate(rateId, { percents, display: String(form.get("display") ?? "") }, await currentStaff());
  });
  if (!result.ok) return result;
  revalidatePath("/", "layout");
  redirect(`/rates?changed=${encodeURIComponent(rateId)}&reopened=${result.data.reopened}`);
}
