import type { Metadata } from "next";
import Link from "next/link";
import { Empty, PageHead, StatusBadge } from "@/components/ui";
import { can, currentStaff, STAFF, type StaffActor } from "@/lib/core/actors";
import { CHANNEL_LABEL, formatDay, PRODUCT_LABEL, SEVERITY_LABEL } from "@/lib/core/format";
import { SEVERITIES, type Asset } from "@/lib/core/types";
import { getQueue, marketerAds, nextInQueue, type Priority, type QueueItem } from "@/lib/queue";
import { AssignControl } from "./queue-assign";

export async function generateMetadata(): Promise<Metadata> {
  return { title: can(await currentStaff(), "asset.decide") ? "Review queue" : "Your ads" };
}

export default async function QueuePage({ searchParams }: PageProps<"/">) {
  const me = await currentStaff();
  return can(me, "asset.decide") ? <ReviewerQueue me={me} show={(await searchParams).show} /> : <MarketerAds />;
}

const VIEWS = [["all", "All"], ["mine", "Assigned to me"], ["unassigned", "Unassigned"]] as const;
const LEVEL: Record<Priority["level"], [label: string, tone: string]> = { urgent: ["Urgent", "level-high"], high: ["High", "level-medium"], normal: ["Normal", ""] };

async function ReviewerQueue({ me, show }: { me: StaffActor; show: string | string[] | undefined }) {
  const [queue, next] = await Promise.all([getQueue(), nextInQueue(me.id, 0)]);
  const lists: Record<(typeof VIEWS)[number][0], QueueItem[]> = {
    all: queue, mine: queue.filter((item) => item.assignedTo === me.id), unassigned: queue.filter((item) => item.assignedTo === null),
  };
  const view = VIEWS.find(([key]) => key === show)?.[0] ?? "all";
  const items = lists[view];
  const people = STAFF.filter((person) => can({ kind: "staff", ...person }, "asset.decide")).map(({ id, name }) => ({ id, name }));
  return (
    <>
      <PageHead title="Review queue" actions={next && <Link className="button button-primary" data-tour="review-next" href={`/assets/${next}`}>Review next ad</Link>}>
        Ads waiting on compliance, most urgent first.
      </PageHead>
      <nav className="tabs" aria-label="Filter the queue">
        {VIEWS.map(([key, label]) => (
          <Link key={key} aria-current={key === view ? "page" : undefined} href={key === "all" ? "/" : `/?show=${key}`}>
            {label} ({lists[key].length})
          </Link>
        ))}
      </nav>
      {items.length === 0 ? (
        <Empty title={view === "mine" ? "Nothing is assigned to you" : view === "unassigned" ? "Every ad has a reviewer" : "The queue is empty"}>
          {view === "all" ? "New and revised ads appear here." : <Link href="/">See the whole queue</Link>}
        </Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th scope="col">Ad</th><th scope="col">Priority</th><th scope="col">Open findings</th><th scope="col">Launch</th><th scope="col">Reviewer</th></tr></thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} data-tour={`ad-${item.ref}`}>
                  <td style={{ minWidth: 260 }}><AdCell ad={item} version={item.versionNumber} /></td>
                  <td style={{ minWidth: 200 }}>
                    <div className="stack-tight">
                      <div><span className={`level ${LEVEL[item.priority.level][1]}`}>{LEVEL[item.priority.level][0]}</span></div>
                      <span className="small muted">{item.priority.reasons.map((reason, index) => (index === 0 ? reason : reason.toLowerCase())).join(", ") || "No urgent signals"}</span>
                    </div>
                  </td>
                  <td><Findings item={item} /></td>
                  <td style={{ whiteSpace: "nowrap" }}>{formatDay(item.launchDate)}</td>
                  <td>
                    <AssignControl key={item.assignedTo} assetId={item.id} adRef={item.ref} assignedTo={item.assignedTo} meId={me.id} people={people} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function AdCell({ ad, version }: { ad: Asset; version?: number }) {
  return (
    <div className="stack-tight">
      <Link href={`/assets/${ad.ref}`}>{ad.title}</Link>
      <span className="small muted">
        <span className="ref">{ad.ref}</span>{version ? `, version ${version}` : ""}, from {ad.submitterName}
        <br />{PRODUCT_LABEL[ad.product]}, {CHANNEL_LABEL[ad.channel].toLowerCase()}
      </span>
    </div>
  );
}

function Findings({ item }: { item: QueueItem }) {
  const counts = SEVERITIES.filter((severity) => item.openFindings[severity] > 0);
  return (
    <div style={{ display: "grid", justifyItems: "start" }}>
      {counts.map((severity) => <span key={severity} className={`level level-${severity}`}>{item.openFindings[severity]} {SEVERITY_LABEL[severity].toLowerCase()}</span>)}
      {counts.length === 0 && <span>None</span>}
      {item.checkStatus !== "complete" && <span className="small muted">{item.checkStatus === "pending" ? "AI check running" : "Rules only"}</span>}
    </div>
  );
}

async function MarketerAds() {
  const ads = await marketerAds();
  const toChange = ads.filter(({ status }) => status === "changes_requested");
  const waiting = ads.filter(({ status }) => status !== "changes_requested");
  return (
    <>
      <PageHead title="Your ads" actions={<Link className="button button-primary" href="/submit">Submit an ad</Link>}>
        The marketing team&apos;s open ads. <Link href="/assets">All ads</Link> has approved, withdrawn and partner ads too.
      </PageHead>
      <section className="stack">
        <h2>Needs your changes ({toChange.length})</h2>
        {toChange.length > 0 ? <AdTable ads={toChange} /> : <Empty title="Nothing to change">Ads that compliance sends back appear here.</Empty>}
      </section>
      <section className="stack">
        <h2>With compliance ({waiting.length})</h2>
        {waiting.length > 0 ? <AdTable ads={waiting} /> : <Empty title="Nothing is waiting for review" />}
      </section>
    </>
  );
}

function AdTable({ ads }: { ads: Asset[] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th scope="col">Ad</th><th scope="col">Status</th><th scope="col">Launch</th></tr></thead>
        <tbody>
          {ads.map((ad) => (
            <tr key={ad.id} data-tour={`ad-${ad.ref}`}>
              <td style={{ minWidth: 200 }}><AdCell ad={ad} /></td>
              <td><StatusBadge status={ad.status} /></td>
              <td style={{ whiteSpace: "nowrap" }}>{formatDay(ad.launchDate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
