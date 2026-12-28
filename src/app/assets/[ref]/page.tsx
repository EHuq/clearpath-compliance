import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MarketerInbox, ReviewerInbox } from "@/app/inbox";
import { Notice } from "@/components/ui";
import { can, currentStaff } from "@/lib/core/actors";
import { getAsset, parseRef } from "@/lib/core/assets";
import { STATUS_LABEL } from "@/lib/core/format";
import { isReviewable } from "@/lib/review";
import { Review } from "./review";

export async function generateMetadata({ params }: { params: Promise<{ ref: string }> }): Promise<Metadata> {
  return { title: `Review ${(await params).ref.toUpperCase()}` };
}

/** Confirms the decision just made on another ad. Reads the ad, so the message is always true. */
async function Decided({ value, here }: { value: string | string[] | undefined; here: string }) {
  const id = typeof value === "string" ? parseRef(value) : null;
  const asset = id && (await getAsset(id))?.asset;
  if (!asset || (asset.status !== "approved" && asset.status !== "changes_requested")) return null;
  return (
    <Notice tone="good">
      {asset.ref} is now &quot;{STATUS_LABEL[asset.status]}&quot;. {asset.ref === here ? <Link href="/">Back to the queue</Link> : "This is the next ad in your queue."}
    </Notice>
  );
}

export default async function ReviewPage({ params, searchParams }: { params: Promise<{ ref: string }>; searchParams: Promise<{ decided?: string | string[]; show?: string | string[] }> }) {
  const id = parseRef((await params).ref);
  const [me, detail, query] = await Promise.all([currentStaff(), id ? getAsset(id) : null, searchParams]);
  if (!detail) notFound();
  const { asset } = detail;
  const review = <><Decided value={query.decided} here={asset.ref} /><Review key={asset.id} detail={detail} me={me} /></>;
  // An ad still being worked on is read beside the list it came from.
  const decides = can(me, "asset.decide");
  if (decides && isReviewable(asset.status)) return <ReviewerInbox me={me} show={query.show} open={asset.ref}>{review}</ReviewerInbox>;
  if (!decides && can(me, "asset.revise") && asset.partnerId === null && (isReviewable(asset.status) || asset.status === "changes_requested")) return <MarketerInbox open={asset.ref}>{review}</MarketerInbox>;
  return review;
}
