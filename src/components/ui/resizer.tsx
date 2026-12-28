"use client";
import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";
import { PANELS, type PanelName, clampWidth } from "./panels";

/**
 * The edge between a side panel and the page. Drag it, or focus it and use the arrow keys. Double-click puts it back.
 * Goes right after its panel. The width lives in a CSS variable on the shell, and in a cookie so the next page starts with it.
 */
export function Resizer({ panel, width: saved, className = "" }: { panel: PanelName; width: number; className?: string }) {
  const { label, min, max, start, step } = PANELS[panel];
  const [width, setWidth] = useState(saved);
  const drag = useRef<{ x: number; width: number } | null>(null);

  /** Moves the edge, and returns where it ended up. */
  const move = (to: number) => {
    const next = clampWidth(panel, Math.min(to, window.innerWidth / 2));
    document.querySelector<HTMLElement>(".shell")?.style.setProperty(`--${panel}-width`, `${next}px`);
    setWidth(next);
    return next;
  };
  const save = (value: number) => { document.cookie = `${panel}_width=${value}; path=/; max-age=31536000; samesite=lax`; };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    // Start from what is on screen, which can be narrower than what was saved on a larger one.
    drag.current = { x: event.clientX, width: event.currentTarget.previousElementSibling?.getBoundingClientRect().width ?? width };
  };
  const onPointerMove = (event: PointerEvent) => {
    if (drag.current) move(drag.current.width + event.clientX - drag.current.x);
  };
  const onPointerEnd = (event: PointerEvent) => {
    // A press without a move changes nothing. A cancelled drag has no position of its own.
    if (drag.current && event.type === "pointerup" && event.clientX !== drag.current.x) save(move(drag.current.width + event.clientX - drag.current.x));
    else if (drag.current) save(width);
    drag.current = null;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const to = { ArrowLeft: width - step, ArrowRight: width + step, Home: min, End: max }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    save(move(to));
  };
  return (
    <div className={`resizer ${className}`} role="separator" aria-orientation="vertical" aria-label={`Width of the ${label}`} title="Drag to resize. Double-click to reset."
      aria-valuenow={width} aria-valuemin={min} aria-valuemax={max} tabIndex={0}
      // Otherwise the browser can start dragging selected text instead, which ends ours.
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd}
      onDoubleClick={() => save(move(start))} onKeyDown={onKeyDown} />
  );
}
