import { AssignControl } from "@/app/queue-assign";
import { VersionCompare } from "@/components/compare";
import { Facts, FindingItem, Notice, PageHead, StatusBadge } from "@/components/ui";
import { getRates } from "@/lib/rates";
import { can, STAFF, type StaffActor } from "@/lib/core/actors";
import type { AssetDetail } from "@/lib/core/assets";
import { getRule } from "@/lib/core/catalogue";
import { effectiveCheckStatus, TIMED_OUT_NOTE } from "@/lib/core/checks";
import { CHANNEL_LABEL, formatDay, formatTime, PRODUCT_LABEL, SEVERITY_LABEL } from "@/lib/core/format";
import { SEVERITIES, type Finding, type Severity, type Version } from "@/lib/core/types";
import { approvalState, comparedWith, highlight, isReviewable, lastDecision, type LastDecision } from "@/lib/review";
import { DecisionPanel, FindingControls, RefreshWhileRunning, RetryCheck, Withdraw } from "./controls";
import { EditableText, EditButton, EditingProvider } from "./editing";
import styles from "./review.module.css";
import { ReviseForm } from "./revise-form";

const imageUrl = (versionId: number) => `/api/images/${versionId}`;

const SEVERITY_RANK = (severity: Severity) => SEVERITIES.indexOf(severity);

/** A finding's number in the colour of its severity. Hollow once dismissed. Links the ad's words and the finding to each other. */
function NumberBlock({ finding, number, to, id }: { finding: Finding; number?: number; to: "finding" | "words"; id?: string }) {
  return (
    <a id={id} href={`#${to}-${finding.id}`} className={`${styles.number} ${styles[finding.severity]}${finding.decision === "dismissed" ? ` ${styles.hollow}` : ""}`}
      aria-label={to === "finding" ? `Finding ${number}, ${finding.severity}` : `Show finding ${number} in the ad`}>{number}</a>
  );
}

/** Copy with flagged words marked by severity. Each mark ends with the number of its finding. */
function Copy({ text, findings, numbers }: { text: string; findings: Finding[]; numbers: Map<number, number> }) {
  const parts = highlight(text, findings.filter((finding) => finding.decision !== "dismissed"));
  const byId = new Map(findings.map((finding) => [finding.id, finding]));
  const linked = new Set<number>();
  return (
    <p className={styles.copy}>
      {parts.map((part, index) => {
        if (part.findingIds.length === 0) return part.text;
        const ending = part.findingIds.filter((id) => !parts[index + 1]?.findingIds.includes(id));
        const worst = part.findingIds.map((id) => byId.get(id)!.severity).sort((a, b) => SEVERITY_RANK(a) - SEVERITY_RANK(b))[0];
        return (
          <span key={index}>
            <mark className={worst}>{part.text}</mark>
            {ending.map((id) => {
              const first = !linked.has(id) && Boolean(linked.add(id));
              return <NumberBlock key={id} finding={byId.get(id)!} number={numbers.get(id)} to="finding" id={first ? `words-${id}` : undefined} />;
            })}
          </span>
        );
      })}
    </p>
  );
}

/** Every problem on one line, worst first: how many, how serious, and what is left to do. */
function AtAGlance({ findings, numbers, deciding }: { findings: Finding[]; numbers: Map<number, number>; deciding: boolean }) {
  const open = findings.filter((finding) => finding.decision === "open").length;
  return (
    <nav className={styles.glance} aria-label="Problems in this ad">
      {SEVERITIES.map((severity) => {
        const found = findings.filter((finding) => finding.severity === severity);
        return found.length > 0 && (
          <span key={severity} className={styles.level}>
            {found.map((finding) => <NumberBlock key={finding.id} finding={finding} number={numbers.get(finding.id)} to="finding" />)}
            <span>{found.length} {SEVERITY_LABEL[severity].toLowerCase()}</span>
          </span>
        );
      })}
      {deciding && <span className={styles.left}>{open === 0 ? "All decided" : `${open} left to decide`}</span>}
    </nav>
  );
}

function DecisionNote({ decision }: { decision: LastDecision }) {
  return (
    <Notice tone={decision.type === "approved" ? "good" : "warn"}>
      <p className="label">{decision.type === "approved" ? "Approved" : "Changes requested"} on version {decision.versionNumber}</p>
      {decision.note && <p className="pre">{decision.note}</p>}
      <p className="small">{decision.by}, {formatTime(decision.at)}{decision.ownAd && ". They also sent this ad."}{decision.ownEdits && ". They edited it before approving."}</p>
    </Notice>
  );
}

function FindingState({ finding }: { finding: Finding }) {
  if (finding.decision !== "open") {
    return (
      <p className="small">
        <span className="label">{finding.decision === "accepted" ? "Accepted, must be fixed" : "Dismissed"}</span> by {finding.decidedBy}
        {finding.decisionReason && <>: {finding.decisionReason}</>}
      </p>
    );
  }
  return finding.prior && <p className="small"><span className="label">Dismissed on version {finding.prior.versionNumber}</span> by {finding.prior.by}: {finding.prior.reason}</p>;
}

function CheckState({ version, status, canRetry }: { version: Version; status: "pending" | "complete" | "rules_only"; canRetry: boolean }) {
  if (status === "complete") return <p className="small muted">Fixed rules and the AI check have run.</p>;
  if (status === "pending") return <Notice><RefreshWhileRunning />AI check running. The fixed rules have run, and this page updates by itself.</Notice>;
  return (
    <Notice>
      <div className="stack-tight">
        <p><span className="label">Rules only.</span> {version.checkNote ?? TIMED_OUT_NOTE}</p>
        {canRetry && <RetryCheck versionId={version.id} />}
      </div>
    </Notice>
  );
}

const REVIEWERS = STAFF.filter((person) => can({ kind: "staff", ...person }, "asset.decide")).map(({ id, name }) => ({ id, name }));

/** One ad with everything needed to decide it, in reading order. The decision stays in view at the bottom. */
export async function Review({ detail, me }: { detail: AssetDetail; me: StaffActor }) {
  const { asset, versions, findings } = detail;
  const [latest] = versions;
  const previous = comparedWith(versions);

  const current = findings.filter((finding) => finding.versionId === latest.id);
  const numbers = new Map(current.map((finding, index) => [finding.id, index + 1]));
  const check = effectiveCheckStatus(latest, new Date());
  const reviewable = isReviewable(asset.status);
  const deciding = reviewable && can(me, "finding.decide");
  const submitter = can(me, "asset.revise") && (asset.partnerId === null || can(me, "partner.manage"));
  const revising = submitter && (asset.status === "changes_requested" || (asset.status === "needs_rereview" && !can(me, "asset.edit")));
  // Reviewer edits since the submitter's own latest version.
  const edits = versions.slice(0, versions.findIndex((version) => !version.byReviewer));
  const editing = reviewable && can(me, "asset.edit");
  // A lead may revise, but it is rarely their job. Their form stays folded, and they keep the reviewer's view.
  const lead = submitter && can(me, "asset.decide");
  // Once an ad is sent back, its submitter needs only what must be fixed.
  const shown = asset.status === "changes_requested" && can(me, "asset.revise") && !lead ? current.filter((finding) => finding.decision === "accepted") : current;
  const inText = new Set([latest.body, latest.disclosures].flatMap((text) => highlight(text, shown)).flatMap(({ findingIds }) => findingIds));
  // Something missing has no words to mark, so it is listed under the ad.
  const unmarked = shown.filter((finding) => finding.decision !== "dismissed" && !inText.has(finding.id));
  const placed = (location: "body" | "disclosures") => shown.filter((finding) => finding.location === location || finding.location === "whole");
  const assignee = STAFF.find((person) => person.id === asset.assignedTo)?.name;
  const decision = await lastDecision(asset.id);

  const changes = previous && (
    <div data-changes tabIndex={-1} className={styles.changes}>
      <VersionCompare before={previous} after={{ ...latest, checkStatus: check }} imageUrl={imageUrl}
        beforeFindings={findings.filter((finding) => finding.versionId === previous.id)} afterFindings={current} />
    </div>
  );
  const text = (
    <>
      <div className="stack-tight"><h3>Ad copy</h3><Copy text={latest.body} findings={placed("body")} numbers={numbers} /></div>
      <div className="stack-tight">
        <h3>Disclosures</h3>
        {latest.disclosures ? <Copy text={latest.disclosures} findings={placed("disclosures")} numbers={numbers} /> : <p className="muted">None.</p>}
      </div>
    </>
  );

  return (
    <EditingProvider versionId={latest.id}>
    <article className={styles.review}>
      <PageHead title={asset.title} actions={<StatusBadge status={asset.status} />} />
      <Facts items={[
        ["Ad number", asset.ref, "whole"], ["Product", PRODUCT_LABEL[asset.product]], ["Channel", CHANNEL_LABEL[asset.channel]],
        asset.partnerName ? ["Affiliate", asset.partnerName] : ["From", asset.submitterName], ["Launch", formatDay(asset.launchDate), "whole"], ["Reviewer", deciding ? <AssignControl key={asset.assignedTo} assetId={asset.id} adRef={asset.ref} assignedTo={asset.assignedTo} people={REVIEWERS} /> : assignee ?? "Unassigned"],
      ]} />

      {/* A note on an older version is still useful while the next one is reviewed. */}
      {decision && asset.status !== "withdrawn" && <DecisionNote decision={decision} />}
      {asset.status === "needs_rereview" && <Notice tone="warn">A rate this ad quotes has changed since it was approved. The live ad needs another look.</Notice>}
      {asset.status === "changes_requested" && (!revising || lead) && <Notice>Waiting for {asset.partnerName ?? "marketing"} to send a new version.</Notice>}

      {shown.length > 0 && <AtAGlance findings={shown} numbers={numbers} deciding={deciding} />}
      {/* After a reviewer's own edit, what changed is the first thing to check. */}
      {latest.byReviewer && changes}

      <div className={styles.sides}>
      <section className={`panel stack ${styles.ad}`} aria-label={`Version ${latest.number}`} data-tour="ad">
        <div className={styles.head}>
          <div className="stack-tight">
            <h2>Version {latest.number}</h2>
            <p className="small muted">{latest.byReviewer ? "Edited in review" : "Sent"} by {latest.createdBy}, {formatTime(latest.createdAt)}</p>
            {latest.number === 1 && latest.changeNote && <p className="small"><span className="label">Note for the reviewer:</span> {latest.changeNote}</p>}
          </div>
          {editing && <EditButton />}
        </div>
        {editing ? (
          <EditableText key={latest.id} assetId={asset.id} version={{ id: latest.id, number: latest.number, body: latest.body, disclosures: latest.disclosures }} submitter={asset.partnerName ?? asset.submitterName}
            check={{ product: asset.product, channel: asset.channel, source: asset.source, rates: await getRates(asset.product) }}>{text}</EditableText>
        ) : text}
        {unmarked.length > 0 && (
          <div className="stack-tight">
            <h3>Missing, or about the whole ad</h3>
            <ul className={styles.unmarked}>{unmarked.map((finding) => <li key={finding.id}><NumberBlock finding={finding} number={numbers.get(finding.id)} to="finding" id={`words-${finding.id}`} /> {getRule(finding.ruleId).name}</li>)}</ul>
          </div>
        )}
        {latest.hasImage && <div className="stack-tight"><h3>Image</h3><img className={styles.image} src={imageUrl(latest.id)} alt={`Image in ${asset.title}`} /></div>}
      </section>
      <section className="panel stack" aria-labelledby="findings-title" data-tour="findings">
        <h2 id="findings-title">{shown === current ? "Findings" : "What to fix"} ({shown.length})</h2>
        <CheckState version={latest} status={check} canRetry={reviewable && can(me, "check.retry")} />
        {shown.length === 0 ? (
          <p className="muted">{shown !== current ? "No findings were accepted. See the note above." : check === "pending" ? "Nothing found so far." : "No problems found. A person still decides."}</p>
        ) : (
          <ol className={styles.findings}>
            {shown.map((finding) => (
              <li key={finding.id} id={`finding-${finding.id}`}>
                <FindingItem finding={finding} brief={finding.decision === "dismissed"} number={finding.decision === "dismissed" ? <span className={`${styles.number} ${styles[finding.severity]} ${styles.hollow}`}>{numbers.get(finding.id)}</span> : <NumberBlock finding={finding} number={numbers.get(finding.id)} to="words" />}>
                  <FindingState finding={finding} />
                  {deciding && <FindingControls finding={{ id: finding.id, decision: finding.decision, prior: finding.prior }} />}
                </FindingItem>
              </li>
            ))}
          </ol>
        )}
      </section>
      </div>
      {revising && !lead && <ReviseForm key={`revise-${latest.id}`} assetId={asset.id} version={latest} />}
      {revising && lead && (
        <details key={`revise-${latest.id}`}>
          <summary>Send version {latest.number + 1} yourself</summary>
          <div className="stack-tight" style={{ marginTop: 12 }}>
            {asset.partnerName && <p className="small">{asset.partnerName} will see your version in their portal.</p>}
            <ReviseForm assetId={asset.id} version={latest} />
          </div>
        </details>
      )}
      {!latest.byReviewer && changes}
      {versions.length > 2 && (
        <section className="panel stack-tight">
          <h2>Earlier versions</h2>
          <ul className={styles.history}>
            {versions.slice(1).map((version) => (
              <li key={version.id}>
                <details>
                  <summary>Version {version.number}, {version.byReviewer && `edited in review by ${version.createdBy}, `}{formatTime(version.createdAt)}</summary>
                  <div className="stack-tight">
                    {version.changeNote && <p className="small"><span className="label">{version.number === 1 ? "Note for the reviewer:" : "What changed:"}</span> {version.changeNote}</p>}
                    <p className="pre">{version.body}</p>
                    {version.disclosures && <p className="pre small muted">{version.disclosures}</p>}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}
      {submitter && asset.status !== "withdrawn" && <Withdraw assetId={asset.id} />}
      {deciding && <DecisionPanel key={`decide-${latest.id}`} assetId={asset.id} assetRef={asset.ref} versionId={latest.id} ownAd={versions.some((version) => version.createdBy === me.name && !version.byReviewer)} ownEdits={edits.some((version) => version.createdBy === me.name)} state={approvalState(asset.status, check, current)} />}
    </article>
    </EditingProvider>
  );
}
