/** The rule engine. Owned by A1. Pure functions: no database, clock or network. */
import { rulesFor, type Rule } from "../../core/catalogue";
import type { CheckInput, NewFinding } from "../../core/types";
import { MATCHERS } from "./matchers";
import { scanPercents } from "./percents";

/** Finds problems for one rule. Returns a match per separate problem, or [] when the ad is fine. */
export type Matcher = (input: CheckInput) => RuleMatch[];
export interface RuleMatch {
  location: NewFinding["location"];
  /** Copied exactly from the text, so the screen can highlight it. "" when something is missing. */
  quote: string;
  /** One sentence on what is wrong in this ad. */
  explanation: string;
  /** Overrides the catalogue fix when a better one is known, e.g. the current rate. */
  suggestedFix?: string;
}

/** One matcher per "fixed" rule. A test fails if any fixed rule lacks one. */
export { MATCHERS };

/** Runs every fixed rule that applies to this product, channel and source. Same input, same output, same order. */
export function runRules(input: CheckInput): NewFinding[] {
  const seen = new Set<string>();
  return rulesFor(input, "fixed")
    .flatMap((rule) => (MATCHERS[rule.id]?.(input) ?? []).map((match) => toFinding(rule, match)))
    .filter((finding) => {
      const key = JSON.stringify([finding.ruleId, finding.location, finding.quote]);
      return !seen.has(key) && Boolean(seen.add(key));
    });
}

export interface PercentMention {
  value: number;
  text: string;      // e.g. "8.99% APR"
  index: number;
  kind: "rate" | "other"; // "other": cash back, discount, down payment, share of people
  labelledApr: boolean;   // for a range, "8.99% to 29.99% APR" labels both ends
}
/** Finds every percentage and decides from nearby words whether it is a rate. Shared by the rate rules. */
export function findPercents(text: string): PercentMention[] {
  return scanPercents(text).map(({ value, text: words, index, kind, labelledApr }) => ({ value, text: words, index, kind, labelledApr }));
}

/** Ids of library rates whose percentages all appear in the text as rates. F1's linkRates uses it. */
export function matchRates(text: string, rates: CheckInput["rates"]): string[] {
  const stated = findPercents(text).filter((mention) => mention.kind === "rate").map((mention) => mention.value);
  return rates.filter((rate) => rate.percents.every((percent) => stated.some((value) => Math.abs(value - percent) < 0.0005))).map((rate) => rate.id);
}

/** Builds a finding from a rule and a match. */
export function toFinding(rule: Rule, match: RuleMatch): NewFinding {
  return {
    ruleId: rule.id, origin: "rule", severity: rule.severity, location: match.location, quote: match.quote,
    explanation: match.explanation, suggestedFix: match.suggestedFix ?? rule.fix,
  };
}
