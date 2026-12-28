import type { Metadata } from "next";
import { Empty, PageHead } from "@/components/ui";

export const metadata: Metadata = { title: "Submit an ad" };

export default async function SubmitPage() {
  return (
    <>
      <PageHead title="Submit an ad" />
      <Empty title="Not built yet">Ticket B1 adds this page.</Empty>
    </>
  );
}
