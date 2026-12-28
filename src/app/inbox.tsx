import Link from "next/link";
import type { ReactNode } from "react";
import { FindingBlocks, StatusBadge } from "@/components/ui";
import { STAFF, type StaffActor } from "@/lib/core/actors";
import { CHANNEL_LABEL, formatDay, PRODUCT_LABEL } from "@/lib/core/format";
import type { Asset } from "@/lib/core/types";
import { getQueue, marketerAds, nextInQueue, quickToClear, type Priority, type QueueItem } from "@/lib/queue";
import { KeepInView } from "./inbox-scroll";
import styles from "./inbox.module.css";
import { AssignToMe } from "./queue-assign";

/**
 * A list of ads beside the one being read, like email. On a narrow screen only one of them shows.
 * `chosen` is false when an ad is shown just because it is first, so a phone shows the list instead.
 */
function Inbox({ list, chosen, back, children }: { list: ReactNode; chosen: boolean; back: string; children: ReactNode }) {
  return (
    <div className={styles.inbox} data-inbox data-chosen={chosen}>
      <section className={styles.list} aria-label="Ads">{list}</section>
      <div className={styles.pane}>
        <Link className={styles.back} href={back}>Back to the list</Link>
        {children}
      </div>
    </div>
  );
}

function Item({ ad, href, open, lead, children }: { ad: Asset; href: string; open: boolean; lead: ReactNode; children: ReactNode }) {
  return (
    <li className={styles.item} data-tour={`ad-${ad.ref}`} data-open={open || undefined}>
      <div className={styles.line}><span>{lead}</span><span className="ref">{formatDay(ad.launchDate)}</span></div>
      <Link href={href} className={styles.title} aria-current={open ? "true" : undefined}>{ad.title}</Link>
      {children}
    </li>
  );
}

const VIEWS = [["all", "All"], ["mine", "Mine"], ["unassigned", "Unassigned"], ["quick", "Quick to clear"]] as const;
export type View = (typeof VIEWS)[number][0];
export const parseView = (show: string | string[] | undefined): View => VIEWS.find(([key]) => key === show)?.[0] ?? "all";
export const inView = (queue: QueueItem[], view: View, me: StaffActor) => queue.filter((item) => view === "all" || (view === "quick" ? quickToClear(item) : item.assignedTo === (view === "mine" ? me.id : null)));

const LEVEL: Record<Priority["level"], [label: string, tone: string]> = { urgent: ["Urgent", "level-high"], high: ["High", "level-medium"], normal: ["Normal", ""] };

/** The review queue beside one ad. */
export async function ReviewerInbox({ me, show, open, chosen = true, children }: { me: StaffActor; show: string | string[] | undefined; open: string | null; chosen?: boolean; children: ReactNode }) {
  const [queue, next] = await Promise.all([getQueue(), nextInQueue(me.id, 0)]);
  const view = parseView(show);
  const items = inView(queue, view, me);
  const query = view === "all" ? "" : `?show=${view}`;
  const list = (
    <>
      <div className={styles.head}>
        <div className={styles.line}>
          <h2>Review queue</h2>
          {next && <Link className="button button-small button-primary" data-tour="review-next" href={`/assets/${next}`}>Review next ad</Link>}
        </div>
        <nav className="tabs small" aria-label="Filter the queue">
          {VIEWS.map(([key, label]) => (
            <Link key={key} aria-current={key === view ? "page" : undefined} href={key === "all" ? "/" : `/?show=${key}`}>{label} ({inView(queue, key, me).length})</Link>
          ))}
        </nav>
      </div>
      {items.length === 0 && <p className={styles.none}>{view === "mine" ? "Nothing is assigned to you." : view === "unassigned" ? "Every ad has a reviewer." : view === "quick" ? "Every ad in review has findings to decide." : "The queue is empty."}</p>}
      <ol className={styles.items}>
        {items.map((item) => {
          const [level, tone] = LEVEL[item.priority.level];
          const [first, ...rest] = item.priority.reasons;
          return (
            <Item key={item.id} ad={item} href={`/assets/${item.ref}${query}`} open={item.ref === open}
              lead={<><span className={`level ${tone}`}>{level}</span>, {item.submitterName}</>}>
              <p className="small muted">{first ? [first, ...rest.map((reason) => reason.toLowerCase())].join(", ") : "No urgent signals"}</p>
              <div className={`small ${styles.foot}`}>
                <span>
                  <FindingBlocks counts={item.openFindings} />
                  {item.checkStatus === "pending" && <span className="muted">AI check running</span>}
                </span>
                {item.assignedTo
                  ? <span className="muted">{item.assignedTo === me.id ? "Yours" : STAFF.find(({ id }) => id === item.assignedTo)?.name}</span>
                  : <AssignToMe key={item.id} assetId={item.id} adRef={item.ref} meId={me.id} />}
              </div>
            </Item>
          );
        })}
      </ol>
      <KeepInView open={open} />
    </>
  );
  return <Inbox list={list} chosen={chosen} back={`/${query}`}>{children}</Inbox>;
}

/** The marketing team's open ads beside one of them. */
export async function MarketerInbox({ open, chosen = true, children }: { open: string | null; chosen?: boolean; children: ReactNode }) {
  const ads = await marketerAds();
  const groups = [
    { title: "Needs your changes", none: "Nothing to change.", ads: ads.filter(({ status }) => status !== "in_review") },
    { title: "With compliance", none: "Nothing is waiting for review.", ads: ads.filter(({ status }) => status === "in_review") },
  ];
  const list = (
    <>
      <div className={styles.head}>
        <div className={styles.line}>
          <h2>Your ads</h2>
          <Link className="button button-small button-primary" href="/submit">Submit an ad</Link>
        </div>
      </div>
      {groups.map((group) => (
        <section key={group.title}>
          <h3 className={styles.group}>{group.title} ({group.ads.length})</h3>
          {group.ads.length === 0 && <p className={styles.none}>{group.none}</p>}
          <ol className={styles.items}>
            {group.ads.map((ad) => (
              <Item key={ad.id} ad={ad} href={`/assets/${ad.ref}`} open={ad.ref === open} lead={ad.submitterName}>
                <p className="small muted">{PRODUCT_LABEL[ad.product]}, {CHANNEL_LABEL[ad.channel].toLowerCase()}</p>
                <div><StatusBadge status={ad.status} /></div>
              </Item>
            ))}
          </ol>
        </section>
      ))}
      <KeepInView open={open} />
    </>
  );
  return <Inbox list={list} chosen={chosen} back="/">{children}</Inbox>;
}
