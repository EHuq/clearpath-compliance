/** Text helpers for the matchers. Owned by A1. Positions always refer to the original text. */

/** Swaps typographic characters for plain ones, one for one, so positions still line up with the original. */
export function plain(text: string): string {
  return text.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2010-\u2015]/g, "-").replace(/[\u00a0\u2009\u202f]/g, " ");
}

const FILLER = "a|an|the|any|been|be|is|are|to|you|your|we|or|mean|means|imply|implies|constitute|offer|promise|require|result|in|involve|cause|trigger|need|do|perform|run";
const NEGATED = new RegExp(`(?:\\b(?:not|never|no|without|cannot|nor)|n't)\\s+(?:(?:${FILLER})\\s+){0,4}$`, "i");

/** True when the words just before `index` negate what follows, as in "does not guarantee approval". */
export function isNegated(text: string, index: number): boolean {
  return NEGATED.test(text.slice(Math.max(0, index - 80), index));
}

export interface Span { index: number; quote: string }

/** Every match of any pattern, in order. When matches overlap, only the first (or longest at the same place) is kept. */
export function findSpans(original: string, patterns: RegExp[]): Span[] {
  const text = plain(original);
  const found = patterns.flatMap((pattern) =>
    [...text.matchAll(new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`))]
      .map((match) => ({ index: match.index, quote: original.slice(match.index, match.index + match[0].length) })));
  found.sort((a, b) => a.index - b.index || b.quote.length - a.quote.length);
  let end = -1;
  return found.filter((span) => {
    if (span.quote === "" || span.index < end) return false;
    end = span.index + span.quote.length;
    return true;
  });
}

/** The sentence around a position. A dot inside a number does not end a sentence. */
export function sentenceAt(text: string, index: number): string {
  const start = Math.max(...[...text.slice(0, index).matchAll(/[.!?](?=\s)|\n/g)].map((match) => match.index + 1), 0);
  const rest = text.slice(index).search(/[.!?](?=\s|$)|\n/);
  return text.slice(start, rest < 0 ? undefined : index + rest);
}
