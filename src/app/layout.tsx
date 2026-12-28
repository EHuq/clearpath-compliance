import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { TopBar } from "@/components/ui/nav";
import { currentStaff, STAFF } from "@/lib/core/actors";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "ClearPath Review", template: "%s | ClearPath Review" },
  description: "Marketing compliance review for ClearPath Financial, a fictional lender.",
};
// Room for the AI check, which may try two models.
export const maxDuration = 60;

export default async function RootLayout({ children }: { children: ReactNode }) {
  const me = await currentStaff();
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>
        <a className="skip" href="#main">Skip to content</a>
        <TopBar staff={STAFF} currentId={me.id} />
        <main id="main" className="page">{children}</main>
      </body>
    </html>
  );
}
