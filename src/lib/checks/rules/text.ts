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

const COUNT = "(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|eighteen|twenty(?:[\\s-](?:one|four))?)";
const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?";
const YEAR = "(?:20\\d\\d|'\\d\\d)";
const DATE = `(?:${MONTH}(?:\\s+\\d{1,2}(?:st|nd|rd|th)?\\b)?(?:,?\\s+${YEAR})?|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}(?:,?\\s+${YEAR})?|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?|\\d{4}-\\d{2}-\\d{2}|${YEAR})`;
const LAST_DAY = `(?:(?:on|in|to|at)\\s+)?(?:(?:the\\s+)?(?:end|last day)\\s+of\\s+|(?:early|mid|late)[\\s-]+)?${DATE}`;

/** "for 12 months", "until June 2028", "January to June", "between May 1 and July 31": a rate that lasts for a limited time. */
export const LIMITED_TIME = new RegExp([
  `\\bfor\\s+(?:(?:the|your|a|an|up to)\\s+)*(?:(?:first|full|entire|whole)\\s+)*(?:${COUNT}[\\s-]+(?:full\\s+)?)?(?:months?|mos?\\b|billing|statement|weeks?|days?|years?)`,
  `\\b(?:until|till?|through|thru|end(?:s|ing)?|expir(?:es?|ing)|(?:good|valid) to)\\s+${LAST_DAY}`,
  `${DATE}\\s*(?:-|to|until|till?|through|thru)\\s*${LAST_DAY}`,
  `\\bbetween\\s+${DATE}\\s+and\\s+${LAST_DAY}`,
  `\\b(?:now|today)\\s*(?:-|to)\\s*${LAST_DAY}`,
].join("|"), "i");

/** Any wording that says how long an intro rate lasts, including "a 15-month intro APR" and "your first year". */
export const STATES_LENGTH = new RegExp([
  LIMITED_TIME.source,
  `\\b${COUNT}[\\s-]+(?:full\\s+)?(?:months?|mos?|billing (?:cycles?|periods?)|statement (?:cycles?|periods?))\\b`,
  `\\b${COUNT}[\\s-]+years?\\s+intro`,
  `\\bfirst\\s+(?:${COUNT}\\s+)?(?:years?|billing (?:cycles?|periods?))\\b`,
].join("|"), "i");
