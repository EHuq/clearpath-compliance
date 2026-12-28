"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { endTourAction, goToStepAction, startTourAction } from "@/app/tour-actions";
import { Notice } from "@/components/ui";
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
        // Leave the page alone when the part is in view, so the change of person in the header stays visible.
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
      <button type="button" className="button button-small" onClick={copy}><span aria-live="polite">{message}</span></button>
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
    <div key={`${active.flow}-${active.index}`} className={styles.banner} role="status">
      <strong>You are now {who}, {role}</strong>
      <span>{before ? `The tour switched you from ${before.who}.` : "The tour chose this person for you."}{role === "affiliate" && " This is what an outside partner sees."}</span>
    </div>
  );
}

export function Tour({ view, staffId, panel: savedPanel }: { view: TourView; staffId: string; panel: Panel }) {
  const { flows, active } = view;
  const path = usePathname();
  const [panel, setPanel] = useState(savedPanel);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  /** Set when Next was pressed before the step was done. */
  const [waiting, setWaiting] = useState<string | null>(null);
  const stepKey = active ? `${active.flow}-${active.index}` : "";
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
    const { shows, index } = active;
    if (!skip && shows && !document.querySelector(`[data-tour="${shows.target}"]`)) return setWaiting(shows.waiting);
    run((here) => (last ? endTourAction(true, skip) : goToStepAction(index + 1, here, skip)));
  };

  const last = active !== null && active.index === active.steps.length - 1;

  return (
    <>
      <button type="button" className={`button button-primary ${styles.opener}`} data-panel={panel} onClick={() => show("open")}>Feature tour</button>
      <aside className={styles.tour} data-panel={panel} aria-label="Feature tour" aria-busy={pending}>
        <div className={styles.head}>
          <h2>Feature tour</h2>
          <button type="button" className="button button-small" onClick={() => show("closed")}>Hide</button>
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
                      <span className="small muted">{flow.steps} steps{flow.done && <span className={`badge badge-good ${styles.done}`}>Done</span>}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <>
              <div><button type="button" className="button button-small" disabled={pending} onClick={() => run(() => endTourAction(false))}>All features</button></div>
              <h3>{active.title}</h3>
              <ol className={styles.steps}>
                {active.steps.map((item, index) => (
                  <li key={item.title} aria-current={index === active.index ? "step" : undefined} id={index === active.index ? "tour-now" : undefined}>
                    {index < active.index ? (
                      <button type="button" className={styles.step} disabled={pending} onClick={() => run((here) => goToStepAction(index, here))}>
                        <span>{item.title}</span>
                        <span className="small muted">{item.who}</span>
                      </button>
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
                        {away && (
                          <div className="stack-tight">
                            <p className="small">This step is on another screen. If you have finished it, press Next.</p>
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
            {waiting && (
              <div className={`notice notice-warn stack-tight ${styles.waiting}`} role="alert">
                <p className="small">{waiting} Follow the steps above, or skip.{!last && !active.shows && " If you skip, the tour does it for you."}</p>
                <div><button type="button" className="button button-small" disabled={pending} onClick={() => next(true)}>Skip this step</button></div>
              </div>
            )}
          </div>
        )}
      </aside>
    </>
  );
}
