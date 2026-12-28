import type { Metadata } from "next";
import Link from "next/link";
import { Empty } from "@/components/ui";
import { can, currentStaff } from "@/lib/core/actors";
import { getAsset } from "@/lib/core/assets";
import { getQueue, marketerAds } from "@/lib/queue";
import { Review } from "./assets/[ref]/review";
import { inView, MarketerInbox, parseView, ReviewerInbox } from "./inbox";

export async function generateMetadata(): Promise<Metadata> {
  return { title: can(await currentStaff(), "asset.decide") ? "Review queue" : "Your ads" };
}

/** The list, with its first ad already open. */
export default async function QueuePage({ searchParams }: PageProps<"/">) {
  const [me, { show }] = await Promise.all([currentStaff(), searchParams]);
  const reviewer = can(me, "asset.decide");
  const view = parseView(show);
  const first = (reviewer ? inView(await getQueue(), view, me) : await marketerAds())[0];
  const detail = first && await getAsset(first.id);
  const open = detail ? detail.asset.ref : null;
  const pane = detail ? <Review key={detail.asset.id} detail={detail} me={me} /> : (
    <Empty title="No ad to show">{!reviewer ? "Submit an ad to see it here." : view === "all" ? "New and revised ads appear here." : <Link href="/">See the whole queue</Link>}</Empty>
  );
  return reviewer
    ? <ReviewerInbox me={me} show={show} open={open} chosen={false}>{pane}</ReviewerInbox>
    : <MarketerInbox open={open} chosen={false}>{pane}</MarketerInbox>;
}
