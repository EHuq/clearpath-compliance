import type { Metadata } from "next";
import localFont from "next/font/local";
import type { CSSProperties, ReactNode } from "react";
import { cookies } from "next/headers";
import { SwitchBanner, Tour } from "@/components/tour";
import { Menu } from "@/components/ui/nav";
import { savedWidth } from "@/components/ui/panels";
import { currentStaff, STAFF } from "@/lib/core/actors";
import { parseTour, TOUR_COOKIE, TOUR_PANEL_COOKIE, tourView } from "@/lib/tour";
import "./globals.css";

const sans = localFont({ src: "./fonts/libre-franklin.woff2", weight: "100 900", variable: "--font-sans" });

export const metadata: Metadata = {
  title: { default: "ClearPath Review", template: "%s | ClearPath Review" },
  description: "Marketing compliance review for ClearPath Financial, a fictional lender.",
};
// Room for the AI check, which may try two models.
export const maxDuration = 60;

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [me, jar] = await Promise.all([currentStaff(), cookies()]);
  const view = await tourView(parseTour(jar.get(TOUR_COOKIE)?.value));
  const panel = jar.get(TOUR_PANEL_COOKIE)?.value;
  const tourWidth = savedWidth("tour", jar.get("tour_width")?.value);
  const menuWidth = savedWidth("menu", jar.get("menu_width")?.value);
  return (
    <html lang="en" className={sans.variable}>
      <body>
        <a className="skip" href="#main">Skip to content</a>
        <div className="shell" style={{ "--tour-width": `${tourWidth}px`, "--menu-width": `${menuWidth}px` } as CSSProperties}>
          <Tour view={view} staffId={me.id} panel={panel === "open" || panel === "closed" ? panel : "auto"} width={tourWidth} />
          <div className="shell-main">
            <SwitchBanner active={view.active} />
            <div className="frame">
              <Menu staff={STAFF} currentId={me.id} width={menuWidth} />
              <div className="content"><main id="main" className="page">{children}</main></div>
            </div>
          </div>
        </div>
      </body>
    </html>
  );
}
