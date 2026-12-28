"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { switchRole } from "@/app/actions";
import { Resizer } from "./resizer";

const LINKS = [
  ["/dashboard", "Dashboard"], ["/", "Queue"], ["/assets", "All ads"], ["/submit", "Submit an ad"],
  ["/partners", "Partners"], ["/rates", "Rates"], ["/audit", "Audit trail"],
] as const;

/** The main menu: beside the page when there is room, above it when there is not. */
export function Menu({ staff, currentId, width }: { staff: { id: string; name: string; role: string }[]; currentId: string; width: number }) {
  const path = usePathname();
  const form = useRef<HTMLFormElement>(null);
  // Flash the control when the person changes, however it happened.
  const last = useRef(currentId);
  useEffect(() => {
    if (last.current === currentId) return;
    last.current = currentId;
    form.current?.animate([{ boxShadow: "0 0 0 0 #e1ad01" }, { boxShadow: "0 0 0 6px #e1ad01" }, { boxShadow: "0 0 0 0 #e1ad01" }], { duration: 700, iterations: 3 });
  }, [currentId]);
  // Affiliates never see staff navigation.
  if (path.startsWith("/p/")) {
    return <div className="topbar"><span className="brand">ClearPath partner review</span></div>;
  }
  return (<>
    <header className="menu">
      <Link href="/" className="brand">ClearPath Review</Link>
      <nav className="nav" aria-label="Main">
        {LINKS.map(([href, label]) => (
          <Link key={href} href={href} aria-current={(href === "/" ? path === "/" || path.startsWith("/assets/") : href === "/assets" ? path === href : path.startsWith(href)) ? "page" : undefined}>{label}</Link>
        ))}
      </nav>
      <form action={switchRole} ref={form} className="role">
        <label htmlFor="staff">Viewing as</label>
        <select id="staff" className="input" name="staff" key={currentId} defaultValue={currentId} onChange={() => form.current?.requestSubmit()}>
          {staff.map((person) => <option key={person.id} value={person.id}>{person.name} ({person.role})</option>)}
        </select>
        <noscript><button className="button button-small">Switch</button></noscript>
      </form>
    </header>
    <Resizer panel="menu" width={width} />
  </>);
}
