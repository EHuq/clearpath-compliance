import type { Metadata } from "next";
import { Empty, PageHead } from "@/components/ui";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  return (
    <>
      <PageHead title="Dashboard" />
      <Empty title="Not built yet">Ticket E2 adds this page.</Empty>
    </>
  );
}
