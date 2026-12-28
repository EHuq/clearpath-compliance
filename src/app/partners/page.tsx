import type { Metadata } from "next";
import { Empty, PageHead } from "@/components/ui";

export const metadata: Metadata = { title: "Partners" };

export default async function PartnersPage() {
  return (
    <>
      <PageHead title="Partners" />
      <Empty title="Not built yet">Ticket D1 adds this page.</Empty>
    </>
  );
}
