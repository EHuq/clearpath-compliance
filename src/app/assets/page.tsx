import type { Metadata } from "next";
import { Empty, PageHead } from "@/components/ui";

export const metadata: Metadata = { title: "All ads" };

export default async function AssetsPage() {
  return (
    <>
      <PageHead title="All ads" />
      <Empty title="Not built yet">Ticket B2 adds this page.</Empty>
    </>
  );
}
