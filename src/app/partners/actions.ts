"use server";
import { revalidatePath } from "next/cache";
import { currentStaff } from "@/lib/core/actors";
import { toResult } from "@/lib/core/errors";
import type { Result } from "@/lib/core/types";
import { addPartner, partnerLink, replaceLink } from "@/lib/partners";

export async function addPartnerAction(_: unknown, form: FormData): Promise<Result<{ name: string; path: string }>> {
  return toResult(async () => {
    const partner = await addPartner({ name: String(form.get("name") ?? ""), contactEmail: String(form.get("contactEmail") ?? "") }, await currentStaff());
    revalidatePath("/partners");
    return { name: partner.name, path: `/p/${partner.token}` };
  });
}

export async function showLinkAction(partnerId: number): Promise<Result<string>> {
  return toResult(async () => partnerLink(partnerId, await currentStaff()));
}

export async function replaceLinkAction(partnerId: number): Promise<Result<string>> {
  return toResult(async () => {
    const actor = await currentStaff();
    await replaceLink(partnerId, actor);
    return partnerLink(partnerId, actor);
  });
}
