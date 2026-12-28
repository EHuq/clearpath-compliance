import type { Metadata } from "next";
import { Empty, PageHead } from "@/components/ui";

export const metadata: Metadata = { title: "Audit trail" };

export default async function AuditPage() {
  return (
    <>
      <PageHead title="Audit trail" />
      <Empty title="Not built yet">Ticket D2 adds this page.</Empty>
    </>
  );
}
