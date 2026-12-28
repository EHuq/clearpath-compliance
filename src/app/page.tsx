import type { Metadata } from "next";
import { Empty, PageHead } from "@/components/ui";

export const metadata: Metadata = { title: "Review queue" };

export default async function QueuePage() {
  return (
    <>
      <PageHead title="Review queue" />
      <Empty title="Not built yet">Ticket B2 adds this page.</Empty>
    </>
  );
}
