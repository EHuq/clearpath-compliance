"use client";
import { useEffect, useRef } from "react";

/** Scrolls the list, and only the list, to the open ad. Each ad is its own page, so the list starts at the top again. */
export function KeepInView({ open }: { open: string | null }) {
  const here = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const list = here.current?.parentElement;
    const item = list?.querySelector<HTMLElement>("[data-open]");
    if (!list || !item) return;
    const [box, row] = [list.getBoundingClientRect(), item.getBoundingClientRect()];
    if (row.bottom > box.bottom) list.scrollTop += row.bottom - box.bottom;
  }, [open]);
  return <span ref={here} hidden />;
}
