import type { Metadata } from "next";
import { Empty, PageHead } from "@/components/ui";

export const metadata: Metadata = { title: "Rates" };

export default async function RatesPage() {
  return (
    <>
      <PageHead title="Rates" />
      <Empty title="Not built yet">Ticket E1 adds this page.</Empty>
    </>
  );
}
