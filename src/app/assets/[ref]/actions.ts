"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { currentStaff } from "@/lib/core/actors";
import { editInReview, readImage, submitRevision, withdrawAsset } from "@/lib/core/assets";
import { retryChecks } from "@/lib/core/checks";
import { toResult } from "@/lib/core/errors";
import { editSchema, revisionSchema, type EditInput, type Result } from "@/lib/core/types";
import { nextInQueue } from "@/lib/queue";
import { approve, decideFinding, requestChanges } from "@/lib/review";

const id = z.number().int().positive();
const text = z.string().max(2_000, "Keep this under 2,000 characters.");
const choiceSchema = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("accepted") }),
  z.object({ decision: z.literal("dismissed"), reason: text }),
  z.object({ decision: z.literal("open") }),
]);
export type Choice = z.infer<typeof choiceSchema>;

const refresh = () => revalidatePath("/assets/[ref]", "page");

export async function decideFindingAction(findingId: number, choice: Choice): Promise<Result> {
  return toResult(async () => {
    await decideFinding(id.parse(findingId), choiceSchema.parse(choice), await currentStaff());
    refresh();
    return undefined;
  });
}

/** The next ad to open. The decision is already saved, so a failure here only means that no ad opens. */
async function nextRef(staffId: string, assetId: number): Promise<string | null> {
  try {
    return await nextInQueue(staffId, assetId);
  } catch (error) {
    console.error("Could not find the next ad", error);
    return null;
  }
}

export async function approveAction(assetId: number, versionId: number, options: { note: string; acknowledgeNoAi: boolean }): Promise<Result<string | null>> {
  return toResult(async () => {
    const me = await currentStaff();
    const { note, acknowledgeNoAi } = z.object({ note: text, acknowledgeNoAi: z.boolean() }).parse(options);
    await approve(id.parse(versionId), { note, acknowledgeNoAi }, me);
    return nextRef(me.id, id.parse(assetId));
  });
}

export async function requestChangesAction(assetId: number, versionId: number, note: string): Promise<Result<string | null>> {
  return toResult(async () => {
    const me = await currentStaff();
    await requestChanges(id.parse(versionId), z.object({ note: text }).parse({ note }).note, me);
    return nextRef(me.id, id.parse(assetId));
  });
}

export async function retryCheckAction(versionId: number): Promise<Result> {
  return toResult(async () => {
    await retryChecks(id.parse(versionId), await currentStaff());
    refresh();
    return undefined;
  });
}

export async function reviseAction(assetId: number, versionId: number, form: FormData): Promise<Result> {
  return toResult(async () => {
    const input = revisionSchema.parse({ body: form.get("body"), disclosures: form.get("disclosures"), changeNote: form.get("changeNote") });
    const image = await readImage(form.get("image"));
    await submitRevision(id.parse(assetId), id.parse(versionId), { ...input, image, keepImage: form.get("keepImage") === "on" }, await currentStaff());
    refresh();
    return undefined;
  });
}

export async function editAction(assetId: number, versionId: number, input: EditInput): Promise<Result> {
  return toResult(async () => {
    await editInReview(id.parse(assetId), id.parse(versionId), editSchema.parse(input), await currentStaff());
    refresh();
    return undefined;
  });
}

export async function withdrawAction(assetId: number): Promise<Result> {
  return toResult(async () => {
    await withdrawAsset(id.parse(assetId), await currentStaff());
    refresh();
    return undefined;
  });
}
