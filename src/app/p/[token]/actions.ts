"use server";
import { revalidatePath } from "next/cache";
import { getAsset, getImage, parseRef, readImage, submitAsset, submitRevision, withdrawAsset } from "@/lib/core/assets";
import { checkDraft, type DraftCheck } from "@/lib/core/checks";
import { AppError, toResult } from "@/lib/core/errors";
import { contentSchema, revisionSchema, submissionSchema, type Result } from "@/lib/core/types";
import { getPartnerByToken, partnerActor, type Partner } from "@/lib/partners";
import { getRates } from "@/lib/rates";

/** The link is the only proof of who is acting, so every action starts here. */
async function partnerFor(token: string): Promise<Partner> {
  const partner = await getPartnerByToken(token);
  if (!partner) throw new AppError("not_found", "This link is no longer valid. Copy your text, then ask ClearPath for a new link.");
  return partner;
}

async function ownAd(partner: Partner, ref: string) {
  const id = parseRef(ref);
  const detail = id && (await getAsset(id, { partnerId: partner.id }));
  if (!detail) throw new AppError("not_found", "We couldn't find that ad.");
  return detail;
}

/** Checks the form without saving it. `ref` is set when revising an ad. */
export async function checkDraftAction(token: string, ref: string | null, form: FormData): Promise<Result<DraftCheck>> {
  return toResult(async () => {
    const partner = await partnerFor(token);
    const fields = Object.fromEntries(form);
    const detail = ref ? await ownAd(partner, ref) : null;
    const { product } = detail ? detail.asset : submissionSchema.pick({ product: true }).parse(fields);
    const content = contentSchema.parse(fields);
    let image = await readImage(form.get("image"));
    if (!image && detail && form.has("keepImage")) image = (await getImage(detail.versions[0].id, { partnerId: partner.id })) ?? undefined;
    return checkDraft({ ...content, product, channel: "affiliate_page", source: "affiliate", rates: await getRates(product), image });
  });
}

export async function submitAction(token: string, form: FormData): Promise<Result<{ ref: string }>> {
  return toResult(async () => {
    const partner = await partnerFor(token);
    const input = submissionSchema.parse({ ...Object.fromEntries(form), channel: "affiliate_page" });
    const { ref } = await submitAsset({ ...input, image: await readImage(form.get("image")) }, partnerActor(partner));
    revalidatePath("/", "layout");
    return { ref };
  });
}

export async function reviseAction(token: string, ref: string, versionId: number, form: FormData): Promise<Result<{ ref: string }>> {
  return toResult(async () => {
    const partner = await partnerFor(token);
    const { asset } = await ownAd(partner, ref);
    const input = revisionSchema.parse(Object.fromEntries(form));
    await submitRevision(asset.id, versionId, { ...input, image: await readImage(form.get("image")), keepImage: form.has("keepImage") }, partnerActor(partner));
    revalidatePath("/", "layout");
    return { ref: asset.ref };
  });
}

export async function withdrawAction(token: string, ref: string): Promise<Result> {
  return toResult(async () => {
    const partner = await partnerFor(token);
    const { asset } = await ownAd(partner, ref);
    await withdrawAsset(asset.id, partnerActor(partner));
    revalidatePath("/", "layout");
    return undefined;
  });
}
