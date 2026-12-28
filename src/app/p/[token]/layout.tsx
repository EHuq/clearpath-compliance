import type { ReactNode } from "react";
import { requirePartner } from "./partner";

/** Checks the link before any page below it, so a bad link always shows the same page. */
export default async function PartnerLayout({ children, params }: { children: ReactNode; params: Promise<{ token: string }> }) {
  await requirePartner((await params).token);
  return children;
}
