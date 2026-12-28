import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Finding, Version } from "@/lib/core/types";
import { compareFindings, diffText, VersionCompare } from "./index";

let nextId = 1;
const finding = (over: Partial<Finding> = {}): Finding => ({
  id: nextId++, versionId: 1, ruleId: "fee-claim", origin: "rule", severity: "high", location: "body", quote: "No hidden fees", explanation: "e", suggestedFix: "f",
  decision: "open", decisionReason: null, decidedBy: null, decidedAt: null, prior: null, ...over,
});
const version = (number: number, over: Partial<Version> = {}): Version => ({
  id: number, assetId: 1, number, body: "Same copy", disclosures: "", hasImage: false, changeNote: "", checkStatus: "complete", checkNote: null,
  checkStartedAt: new Date(0), createdBy: "Maya Chen", byReviewer: false, createdAt: new Date(0), ...over,
});
const render = (before: Version, after: Version, old: Finding[] = [], current: Finding[] = []) =>
  renderToStaticMarkup(<VersionCompare before={before} after={after} beforeFindings={old} afterFindings={current} imageUrl={(id) => `/img/${id}`} />);

describe("compareFindings", () => {
  it("groups findings as fixed, remaining and new", () => {
    const [fixed, kept, keptNow, added] = [finding({ quote: "Act now", ruleId: "urgency" }), finding(), finding({ quote: "no  hidden FEES" }), finding({ quote: "zero fees" })];
    expect(compareFindings([fixed, kept], [keptNow, added])).toEqual({ fixed: [fixed], remaining: [keptNow], added: [added] });
  });
  it("matches findings without a quote by rule alone", () => {
    const [before, after, other] = [finding({ quote: "", ruleId: "nmls-missing", location: "whole" }), finding({ quote: "", ruleId: "nmls-missing", location: "disclosures" }), finding({ quote: "", ruleId: "email-opt-out" })];
    expect(compareFindings([before], [after, other])).toEqual({ fixed: [], remaining: [after], added: [other] });
  });
});

describe("diffText", () => {
  const joined = (parts: ReturnType<typeof diffText>, skip: "added" | "removed") => parts.filter((part) => part.kind !== skip).map((part) => part.text).join("");
  it("rebuilds both texts from its parts", () => {
    for (const [before, after] of [["", ""], ["", "new"], ["old", ""], ["a b c\nd", "a x y\n\nd e"], ["one two", "two one"], [" lead", "lead "]]) {
      const parts = diffText(before, after);
      expect(joined(parts, "added")).toBe(before);
      expect(joined(parts, "removed")).toBe(after);
    }
  });
  it("changes a rate as a whole and keeps a changed phrase together", () => {
    expect(diffText("Rates from 8.99% APR", "Rates from 7.99% APR")).toEqual([
      { kind: "same", text: "Rates from " }, { kind: "removed", text: "8.99%" }, { kind: "added", text: "7.99%" }, { kind: "same", text: " APR" },
    ]);
    expect(diffText("get instant approval today", "get a decision today").map((part) => part.text)).toEqual(["get ", "instant approval", "a decision", " today"]);
  });
  it("ignores the line breaks a browser form adds", () => {
    expect(diffText("a\nb", "a\r\nb")).toEqual([{ kind: "same", text: "a\nb" }]);
  });
  it("stays quick on two long, unrelated texts", () => {
    const long = (word: string) => Array.from({ length: 2_500 }, (_, index) => `${word}${index}`).join(" ");
    const started = Date.now();
    expect(diffText(long("a"), long("b")).map((part) => part.kind)).toEqual(["removed", "added"]);
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});

describe("VersionCompare", () => {
  it("marks changes with elements, not only colour", () => {
    const html = render(version(1, { body: "No fees" }), version(2, { body: "Low fees" }));
    expect(html).toMatch(/<del>.*No.*<\/del>/);
    expect(html).toMatch(/<ins>.*Low.*<\/ins>/);
    expect(html).not.toContain("No text changes");
  });
  it("says when nothing in the text changed", () => { expect(render(version(1), version(2))).toContain("No text changes"); });
  it("shows a removed image", () => {
    const html = render(version(1, { hasImage: true }), version(2));
    expect(html).toContain("/img/1");
    expect(html).toContain("No image.");
  });
  it("warns while fixed findings are uncertain", () => {
    expect(render(version(1), version(2, { checkStatus: "pending" }))).toContain("may still change");
    expect(render(version(1), version(2, { checkStatus: "rules_only" }), [finding({ origin: "ai" })])).toContain("may still apply");
    expect(render(version(1), version(2), [finding({ origin: "ai" })])).not.toContain("may still");
  });
});
