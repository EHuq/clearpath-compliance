import type { Metadata } from "next";
import Link from "next/link";
import { PageHead } from "@/components/ui";
import { AdForm } from "../ad-form";
import { requirePartner } from "../partner";

export const metadata: Metadata = { title: "Submit an ad" };

export default async function PartnerSubmitPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await requirePartner((await params).token);
  return (
    <>
      <Link href={`/p/${token}`}>Back to your ads</Link>
      <PageHead title="Submit an ad">Check your draft first. Fixing problems now saves a round of review.</PageHead>
      <AdForm token={token} />
    </>
  );
}
