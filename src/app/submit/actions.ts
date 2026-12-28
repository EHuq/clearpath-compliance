"use server";
import { z } from "zod";
import { assertCan, currentStaff } from "@/lib/core/actors";
import { readImage, submitAsset } from "@/lib/core/assets";
import { checkDraft, type DraftCheck } from "@/lib/core/checks";
import { toResult } from "@/lib/core/errors";
import { CHANNELS, PRODUCTS, submissionSchema, type Result } from "@/lib/core/types";
import { getRates } from "@/lib/rates";

const formSchema = submissionSchema.extend({
  product: z.enum(PRODUCTS, "Choose a product."),
  channel: z.enum(CHANNELS, "Choose a channel."),
});
/** A check needs only what the checks read, so a draft can be checked before it has a title or date. */
const draftSchema = formSchema.omit({ title: true, launchDate: true });

/** Checks the form without saving it. */
export async function checkDraftAction(form: FormData): Promise<Result<DraftCheck>> {
  return toResult(async () => {
    assertCan(await currentStaff(), "asset.submit");
    const draft = draftSchema.parse(Object.fromEntries(form));
    const image = await readImage(form.get("image"));
    return checkDraft({ ...draft, image, source: "internal", rates: await getRates(draft.product) });
  });
}

/** Saves the ad as version 1 and sends it to compliance. */
export async function submitAdAction(form: FormData): Promise<Result<{ ref: string }>> {
  return toResult(async () => {
    const actor = await currentStaff();
    assertCan(actor, "asset.submit");
    const input = formSchema.parse(Object.fromEntries(form));
    const image = await readImage(form.get("image"));
    const { ref } = await submitAsset({ ...input, image }, actor);
    return { ref };
  });
}
