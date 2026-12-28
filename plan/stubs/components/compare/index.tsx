/** Version comparison. Owned by C2. Used by the review screen (C1) and the affiliate portal (D1). */
import type { ReactNode } from "react";
import type { Finding, Version } from "../../lib/core/types";

export interface FindingChanges {
  fixed: Finding[];     // on the old version only
  remaining: Finding[]; // on both
  added: Finding[];     // on the new version only
}
/** Matches findings by rule and normalised quote. "Missing" findings have no quote and match by rule alone. */
export function compareFindings(before: Finding[], after: Finding[]): FindingChanges { throw new Error("C2"); }

export interface DiffPart { kind: "same" | "added" | "removed"; text: string }
/** Word-level difference using the `diff` package. */
export function diffText(before: string, after: string): DiffPart[] { throw new Error("C2"); }

/**
 * Shows copy and disclosure changes, image before and after if it changed, and the three finding groups.
 * Added and removed words use <ins> and <del> as well as colour. Says "No text changes" when nothing differs.
 * If the new version's AI check has not finished, says that "fixed" may still change.
 */
export function VersionCompare(props: { before: Version; after: Version; beforeFindings: Finding[]; afterFindings: Finding[]; imageUrl: (versionId: number) => string }): ReactNode { throw new Error("C2"); }
