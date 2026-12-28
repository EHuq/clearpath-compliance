import type { Metadata } from "next";
import { Empty, PageHead } from "@/components/ui";

export const metadata: Metadata = { title: "Your ads" };

export default async function PartnerPortalPage() {
  return (
    <>
      <PageHead title="Your ads" />
      <Empty title="Not built yet">Ticket D1 adds this page.</Empty>
    </>
  );
}
