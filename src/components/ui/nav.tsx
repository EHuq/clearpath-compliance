"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { switchRole } from "@/app/actions";

const LINKS = [
  ["/dashboard", "Dashboard"], ["/", "Queue"], ["/assets", "All ads"], ["/submit", "Submit an ad"],
  ["/partners", "Partners"], ["/rates", "Rates"], ["/audit", "Audit trail"],
] as const;

export function TopBar({ staff, currentId }: { staff: { id: string; name: string; role: string }[]; currentId: string }) {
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
    return <div className="topbar"><div className="topbar-inner"><span className="brand">ClearPath partner review</span></div></div>;
  }
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link href="/" className="brand">ClearPath Review</Link>
        <nav className="nav" aria-label="Main">
          {LINKS.map(([href, label]) => (
            <Link key={href} href={href} aria-current={(href === "/" ? path === "/" : path.startsWith(href)) ? "page" : undefined}>{label}</Link>
          ))}
        </nav>
        <form action={switchRole} ref={form} className="role">
          <label htmlFor="staff">Viewing as</label>
          <select id="staff" className="input" name="staff" key={currentId} defaultValue={currentId} onChange={() => form.current?.requestSubmit()}>
            {staff.map((person) => <option key={person.id} value={person.id}>{person.name} ({person.role})</option>)}
          </select>
          <noscript><button className="button button-small">Switch</button></noscript>
        </form>
      </div>
    </header>
  );
}
