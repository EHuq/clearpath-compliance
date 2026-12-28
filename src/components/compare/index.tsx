/** Version comparison. Owned by C2. Used by the review screen (C1) and the affiliate portal (D1). Render it on the server. */
import { diffArrays } from "diff";
import type { ReactNode } from "react";
import { Notice, SeverityLabel } from "@/components/ui";
import { getRule } from "@/lib/core/catalogue";
import { normaliseQuote } from "@/lib/core/checks";
import type { Finding, Version } from "@/lib/core/types";
import styles from "./compare.module.css";

export interface FindingChanges {
  fixed: Finding[];     // on the old version only
  remaining: Finding[]; // on both
  added: Finding[];     // on the new version only
}
/** Matches findings by rule and normalised quote. "Missing" findings have no quote and match by rule alone. */
export function compareFindings(before: Finding[], after: Finding[]): FindingChanges {
  const key = (finding: Finding) => `${finding.ruleId}\n${normaliseQuote(finding.quote)}`;
  const [old, current] = [new Set(before.map(key)), new Set(after.map(key))];
  return {
    fixed: before.filter((finding) => !current.has(key(finding))),
    remaining: after.filter((finding) => old.has(key(finding))),
    added: after.filter((finding) => !old.has(key(finding))),
  };
}

export interface DiffPart { kind: "same" | "added" | "removed"; text: string }

/** Beyond this many changed words, a word-by-word view is slow to compute and unreadable. */
const MAX_EDITS = 2_000;

/**
 * Word-level difference using the `diff` package.
 * Words are split at spaces, so "8.99%" changes as a whole. Neighbouring changed words are joined into one removed and one added part.
 */
export function diffText(before: string, after: string): DiffPart[] {
  // Browsers send line breaks in forms as \r\n. That is not a change to the ad.
  const [from, to] = [before, after].map((text) => text.replace(/\r\n?/g, "\n"));
  const words = (text: string) => text.split(/(\s+)/).filter(Boolean);
  const changes = diffArrays(words(from), words(to), { maxEditLength: MAX_EDITS })
    ?? [{ removed: true, added: false, value: [from] }, { removed: false, added: true, value: [to] }];

  const parts: DiffPart[] = [];
  let [removed, added] = ["", ""];
  const flush = () => {
    if (removed) parts.push({ kind: "removed", text: removed });
    if (added) parts.push({ kind: "added", text: added });
    [removed, added] = ["", ""];
  };
  changes.forEach((change, index) => {
    const text = change.value.join("");
    if (change.removed) removed += text;
    else if (change.added) added += text;
    else if (removed && added && !text.trim() && index < changes.length - 1) {
      // Only a space between two changes: keep the phrase together.
      removed += text;
      added += text;
    } else {
      flush();
      parts.push({ kind: "same", text });
    }
  });
  flush();
  return parts;
}

function TextChanges({ label, before, after }: { label: string; before: string; after: string }) {
  const parts = diffText(before, after);
  const changed = parts.filter((part) => part.kind !== "same");
  if (changed.length === 0) return null;
  return (
    <div className="stack-tight">
      <h3>{label}</h3>
      {changed.every((part) => !part.text.trim()) && <p className="small muted">Only the spacing changed.</p>}
      <p className={styles.text}>
        {parts.map((part, index) => {
          if (part.kind === "same") return part.text;
          const Tag = part.kind === "added" ? "ins" : "del";
          return <Tag key={index}><span className={styles.spoken}>{part.kind === "added" ? " [added: " : " [removed: "}</span>{part.text}<span className={styles.spoken}>] </span></Tag>;
        })}
      </p>
    </div>
  );
}

function Group({ title, empty, findings }: { title: string; empty: string; findings: Finding[] }) {
  return (
    <div className="stack-tight">
      <h3>{title} ({findings.length})</h3>
      {findings.length === 0 ? <p className="small muted">{empty}</p> : (
        <ul className={styles.list}>
          {findings.map((finding) => (
            <li key={finding.id}>
              <span className={styles.item}><span>{getRule(finding.ruleId).name}</span><SeverityLabel severity={finding.severity} /></span>
              {finding.quote && <q className={`small ${styles.quote}`}>{finding.quote}</q>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Shows copy and disclosure changes, image before and after if it changed, and the three finding groups.
 * Added and removed words use <ins> and <del> as well as colour. Says "No text changes" when nothing differs.
 * If the new version's AI check has not finished, says that "fixed" may still change.
 */
export function VersionCompare({ before, after, beforeFindings, afterFindings, imageUrl }: { before: Version; after: Version; beforeFindings: Finding[]; afterFindings: Finding[]; imageUrl: (versionId: number) => string }): ReactNode {
  const { fixed, remaining, added } = compareFindings(beforeFindings, afterFindings);
  const textChanged = [diffText(before.body, after.body), diffText(before.disclosures, after.disclosures)].some((parts) => parts.some((part) => part.kind !== "same"));
  const lostAi = after.checkStatus === "rules_only" && fixed.some((finding) => finding.origin === "ai");
  return (
    <section className="panel stack" data-tour="compare" aria-label={`Changes from version ${before.number} to version ${after.number}`}>
      <div className="stack-tight">
        <h2>Changes since version {before.number}</h2>
        {after.changeNote && <p><span className="label">What changed:</span> {after.changeNote}</p>}
      </div>
      {textChanged ? (
        <>
          <p className="small muted">New words are <ins>underlined</ins>. Removed words are <del>struck through</del>.</p>
          <TextChanges label="Ad copy" before={before.body} after={after.body} />
          <TextChanges label="Disclosures" before={before.disclosures} after={after.disclosures} />
        </>
      ) : <p>No text changes.</p>}
      {(before.hasImage || after.hasImage) && (
        <div className="stack-tight">
          <h3>Image</h3>
          <div className={styles.images}>
            {[before, after].map((version) => (
              <figure key={version.id}>
                <figcaption className="small label">Version {version.number}</figcaption>
                {version.hasImage
                  ? <img src={imageUrl(version.id)} alt={`Ad image in version ${version.number}`} loading="lazy" />
                  : <p className="small muted">No image.</p>}
              </figure>
            ))}
          </div>
        </div>
      )}
      <div className={styles.groups}>
        {after.checkStatus === "pending" && <Notice tone="warn">The AI check on version {after.number} has not finished. &quot;Fixed&quot; may still change.</Notice>}
        {lostAi && <Notice tone="warn">The AI check did not run on version {after.number}. AI suggestions listed as fixed may still apply.</Notice>}
        <Group title="Fixed" empty="Nothing was fixed." findings={fixed} />
        <Group title="Remaining" empty="Nothing carried over." findings={remaining} />
        <Group title="New" empty="Nothing new." findings={added} />
      </div>
    </section>
  );
}
