/** The rule engine. Owned by A1. Pure functions: no database, clock or network. */
import type { CheckInput, NewFinding } from "../../core/types";
import type { Rule } from "../../core/catalogue";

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
export const MATCHERS: Record<string, Matcher> = {};

/** Runs every fixed rule that applies to this product, channel and source. Same input, same output, same order. */
export function runRules(input: CheckInput): NewFinding[] { throw new Error("A1"); }

export interface PercentMention {
  value: number;
  text: string;      // e.g. "8.99% APR"
  index: number;
  kind: "rate" | "other"; // "other": cash back, discount, down payment, share of people
  labelledApr: boolean;   // for a range, "8.99% to 29.99% APR" labels both ends
}
/** Finds every percentage and decides from nearby words whether it is a rate. Shared by the rate rules. */
export function findPercents(text: string): PercentMention[] { throw new Error("A1"); }

/** Ids of library rates whose percentages all appear in the text as rates. F1's linkRates uses it. */
export function matchRates(text: string, rates: CheckInput["rates"]): string[] { throw new Error("A1"); }

/** Builds a finding from a rule and a match. */
export function toFinding(rule: Rule, match: RuleMatch): NewFinding { throw new Error("A1"); }
