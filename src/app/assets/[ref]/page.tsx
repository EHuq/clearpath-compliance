import type { Metadata } from "next";
import { Empty, PageHead } from "@/components/ui";

export const metadata: Metadata = { title: "Review" };

export default async function ReviewPage() {
  return (
    <>
      <PageHead title="Review" />
      <Empty title="Not built yet">Ticket C1 adds this page.</Empty>
    </>
  );
}
