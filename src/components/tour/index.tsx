"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { endTourAction, goToStepAction, startTourAction } from "@/app/tour-actions";
import { Notice } from "@/components/ui";
import { Resizer } from "@/components/ui/resizer";
import type { Result } from "@/lib/core/types";
import type { TourView } from "@/lib/tour";
import styles from "./tour.module.css";

type Panel = "open" | "closed" | "auto";

/** Outlines the part of the screen a step is about, and scrolls to it once. Keeps looking, because pages load and re-render. */
function useSpotlight(target: string | null, key: string) {
  useEffect(() => {
    if (!target) return;
    let current: Element | null = null;
    const look = () => {
      if (current?.isConnected) return;
      const first = current === null;
      current = document.querySelector(`[data-tour="${CSS.escape(target)}"]`);
      if (!current) return;
      current.setAttribute("data-tour-on", "");
      if (first) {
        const { top, bottom, height } = current.getBoundingClientRect();
        const tall = height > window.innerHeight * 0.7;
        // Leave the page alone when the part is in view, so the change of person at the top stays visible.
        if (top >= 0 && (tall ? top < window.innerHeight * 0.5 : bottom <= window.innerHeight)) return;
        current.scrollIntoView({ block: tall ? "start" : "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      }
    };
    look();
    const timer = setInterval(look, 300);
    return () => {
      clearInterval(timer);
      current?.removeAttribute("data-tour-on");
    };
  }, [target, key]);
}

/** Changes each time the work a step waits for appears on screen. Null when it is not there. */
function shownMark(target: string): string | null {
  const found = document.querySelector(`[data-tour="${CSS.escape(target)}"]`);
  return found && (found.getAttribute("data-tour-run") ?? "");
}

/**
 * Calls onDone with the step to open once the current one is done, however the visitor did it.
 * It reacts to the change, so going back to a finished step does not bounce forward again.
 */
function useProgress(active: TourView["active"], key: string, onDone: (to: number) => void) {
  const latest = useRef({ active, onDone });
  useEffect(() => { latest.current = { active, onDone }; });
  useEffect(() => {
    const step = latest.current.active;
    if (!step) return;
    const { shows, watched, index, href, nextHref } = step;
    const markAtStart = shows && shownMark(shows.target);
    let doneAtStart: boolean | undefined;
    let busy = false;
    let stopped = false;
    const finish = (to: number) => {
      if (stopped) return;
      stopped = true;
      latest.current.onDone(to);
    };
    const look = async () => {
      if (busy || stopped || document.hidden) return;
      busy = true;
      const path = window.location.pathname;
      const mark = shows && shownMark(shows.target);
      if (nextHref && path !== href.split("?")[0] && path === nextHref.split("?")[0]) finish(index + 1);
      else if (shows && !shows.stay && mark !== null && mark !== markAtStart) finish(index + 1);
      else if (watched) {
        const to = await fetch("/api/tour", { cache: "no-store" }).then((response) => response.json()).then((body: { step: number | null; to: number | null }) => (body.step === index ? body.to : undefined)).catch(() => undefined);
        if (to !== undefined) {
          if (doneAtStart === undefined) doneAtStart = to !== null;
          else if (to !== null && !doneAtStart) finish(to);
        }
      }
      busy = false;
    };
    look();
    const timer = setInterval(look, 1500);
    return () => { stopped = true; clearInterval(timer); };
  }, [key]);
}

/** Text for the visitor to paste into the page. */
function CopyText({ text }: { text: string }) {
  const [message, setMessage] = useState("Copy");
  const words = useRef<HTMLParagraphElement>(null);
  const copy = () => navigator.clipboard.writeText(text).then(() => setMessage("Copied"), () => {
    getSelection()?.selectAllChildren(words.current!);
    setMessage("Selected, now copy");
  });
  return (
    <div className={styles.copy}>
      <p ref={words} className="small pre">{text}</p>
      <button type="button" className="button button-small button-plain" onClick={copy}><span aria-live="polite">{message}</span></button>
    </div>
  );
}

/** Says who the visitor is now acting as, whenever a step belongs to someone else than the step before. */
export function SwitchBanner({ active }: { active: TourView["active"] }) {
  if (!active) return null;
  const { who, role } = active.steps[active.index];
  const before = active.steps[active.index - 1];
  if (before?.who === who) return null;
  return (
    <div key={`${active.flow}-${active.index}`} className={styles.banner} data-banner role="status">
      <strong>You are now {who}, {role}</strong>
      <span>{before ? `The tour switched you from ${before.who}.` : "The tour chose this person for you."}{role === "affiliate" && " This is what an outside partner sees."}</span>
    </div>
  );
}

export function Tour({ view, staffId, panel: savedPanel, width }: { view: TourView; staffId: string; panel: Panel; width: number }) {
  const { flows, active } = view;
  const path = usePathname();
  const [panel, setPanel] = useState(savedPanel);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  /** Set when Next was pressed before the step was done. */
  const [waiting, setWaiting] = useState<string | null>(null);
  const stepKey = active ? `${active.flow}-${active.index}` : "";
  /** The step about to open by itself, or this one when the last step is done. */
  const [done, setDone] = useState<{ key: string; to: number }>();
  const opening = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(opening.current), [stepKey]);
  useProgress(active, stepKey, (to) => {
    setDone({ key: stepKey, to });
    setWaiting(null);
    // A moment to see the result, and for the page to finish its own move.
    if (to !== active?.index) opening.current = setTimeout(() => run((here) => goToStepAction(to, here, true)), 2000);
  });
  const away = active !== null && (path !== active.href.split("?")[0] || (active.staffId !== null && active.staffId !== staffId));
  // Only on the step's own screen, so nobody acts on the next ad by mistake.
  useSpotlight(active && !away ? active.target : null, `${stepKey} ${path}`);
  // Once someone goes back to work, the reminder is out of date.
  useEffect(() => {
    if (!waiting) return;
    const page = document.getElementById("main");
    const clear = () => setWaiting(null);
    page?.addEventListener("click", clear);
    return () => page?.removeEventListener("click", clear);
  }, [waiting]);
  useEffect(() => { document.getElementById("tour-now")?.scrollIntoView({ block: "nearest" }); }, [stepKey]);

  // A real affiliate opening a link should not see the staff demo.
  if (path.startsWith("/p/") && !active) return null;

  const show = (next: Panel) => {
    setPanel(next);
    document.cookie = `tour_panel=${next}; path=/; max-age=31536000; samesite=lax`;
  };
  const run = (work: (here: string) => Promise<Result<string | null>>) => start(async () => {
    clearTimeout(opening.current);
    setError(undefined);
    setWaiting(null);
    const result = await work(window.location.pathname + window.location.search).catch((problem) => (
      // Opening another screen arrives here as a "redirect" error, after the page has already moved.
      String(problem?.digest).startsWith("NEXT_REDIRECT") ? null : { ok: false, error: "That didn't load. Try again." } as const
    ));
    if (result && !result.ok) setError(result.error);
    else setWaiting(result?.data ?? null);
  });
  const next = (skip: boolean) => {
    if (!active) return;
    if (done?.key === stepKey && done.to > active.index) return run((here) => goToStepAction(done.to, here, true));
    const { shows, index } = active;
    if (!skip && shows && !document.querySelector(`[data-tour="${shows.target}"]`)) return setWaiting(shows.waiting);
    run((here) => (last ? endTourAction(true, skip) : goToStepAction(index + 1, here, skip)));
  };

  const last = active !== null && active.index === active.steps.length - 1;

  return (
    <>
      <button type="button" className={styles.opener} data-panel={panel} onClick={() => show("open")}><span>Feature tour</span></button>
      <aside className={styles.tour} data-panel={panel} aria-label="Feature tour" aria-busy={pending}>
        <div className={styles.head}>
          <h2>Feature tour</h2>
          <button type="button" className="button button-small button-plain" onClick={() => show("closed")}>Hide</button>
        </div>

        <div className={styles.body}>
          {!active ? (
            <>
              <p className="small muted">Choose a feature to walk through it on the real screens. The tour opens each page and switches person for you.</p>
              <ol className={styles.flows}>
                {flows.map((flow) => (
                  <li key={flow.id}>
                    <button type="button" className={styles.flow} disabled={pending} onClick={() => run((here) => startTourAction(flow.id, here))}>
                      <strong>{flow.title}</strong>
                      <span className="small">{flow.summary}</span>
                      <span className="small muted">{flow.steps} steps{flow.done && ", done"}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <>
              <div><button type="button" className="button button-small button-plain" disabled={pending} onClick={() => run(() => endTourAction(false))}>All features</button></div>
              <h3>{active.title}</h3>
              <ol className={styles.steps}>
                {active.steps.map((item, index) => (
                  <li key={item.title} aria-current={index === active.index ? "step" : undefined} id={index === active.index ? "tour-now" : undefined}>
                    {index < active.index ? (
                      <div>
                        <button type="button" className={styles.step} disabled={pending} onClick={() => run((here) => goToStepAction(index, here))}>
                          <span>{item.title}</span>
                          <span className="small muted">{item.who}</span>
                        </button>
                        {/* The tour can move on quickly, so the last step's point stays readable. */}
                        {index === active.index - 1 && <p className={`small ${styles.earlier}`}><span className="label">Notice:</span> {item.notice}</p>}
                      </div>
                    ) : index > active.index ? (
                      <div className={styles.step}>
                        <span>{item.title}</span>
                        <span className="small muted">{item.who}</span>
                      </div>
                    ) : (
                      <div className={`stack-tight ${styles.now}`}>
                        <strong>{item.title}</strong>
                        <p className="small"><span className="badge">You are {item.who}, {item.role}</span></p>
                        <ul className={styles.tasks}>
                          {active.tasks.map((task) => <li key={task.text}>{task.text}{task.copy && <CopyText key={task.copy} text={task.copy} />}</li>)}
                        </ul>
                        <p className="small"><span className="label">Notice:</span> {item.notice}</p>
                        {away && done?.key !== stepKey && (
                          <div className="stack-tight">
                            <p className="small">This step is on another screen. If you have finished it, press {last ? "Finish" : "Next"}.</p>
                            <div><button type="button" className="button button-small" disabled={pending} onClick={() => run((here) => goToStepAction(active.index, here))}>Go to this step&apos;s screen</button></div>
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            </>
          )}
          {error && <Notice tone="error">{error}</Notice>}
        </div>

        {active && (
          <div className={styles.foot}>
            <div className="row">
              <button type="button" className="button" disabled={pending || active.index === 0} onClick={() => run((here) => goToStepAction(active.index - 1, here))}>Back</button>
              <button type="button" className="button button-primary" disabled={pending}
                onClick={() => next(false)}>{pending ? "Opening…" : last ? "Finish" : "Next"}</button>
              <span className="small muted">{active.index + 1} of {active.steps.length}</span>
            </div>
            {done?.key === stepKey ? (
              <p className="small" role="status"><strong>Done.</strong> {done.to === active.index ? "That was the last step. Press Finish." : "Opening the next step…"}</p>
            ) : !waiting && (
              <p className="small muted">{active.auto ? "The tour moves on when you finish this step." : last ? "Press Finish when you're ready." : "Press Next when you're ready."}</p>
            )}
            {waiting && (
              <div className={`notice notice-warn stack-tight ${styles.waiting}`} role="alert">
                <p className="small">{waiting} Follow the steps above, or skip.{!last && !active.shows && " If you skip, the tour does it for you."}</p>
                <div><button type="button" className="button button-small" disabled={pending} onClick={() => next(true)}>Skip this step</button></div>
              </div>
            )}
          </div>
        )}
      </aside>
      <Resizer panel="tour" width={width} className={styles.edge} />
    </>
  );
}
