/** Finds percentages and decides which are interest rates. Owned by A1. */
import type { PercentMention } from "./index";
import { plain } from "./text";

/** A mention with what the matchers need to know about its surroundings. */
export interface ScannedPercent extends PercentMention {
  end: number;
  /** Mentions in one range, such as "8.99% to 29.99%", share a group. */
  group: number;
  /** Said to be an interest rate, as opposed to an APR. A loan ad may state one next to the APR. */
  interestRate: boolean;
  /** 0%, called intro, or limited to a number of months. */
  promotional: boolean;
  /** "Intro" or "introductory" is in the same phrase. */
  labelledIntro: boolean;
}

const NUMBER = /(?<![\d.$])(?<!\d,)(\d{1,3}(?:\.\d+)?)(?:\s*(?:%|percent\b|per cent\b)|(?=\s*(?:-|to)\s*\d{1,3}(?:\.\d+)?\s*(?:%|percent\b|per cent\b)))/gi;
const APR = "(?:APRs?|annual percentage rates?)\\b";
const RATE_WORDS = "(?:(?:fixed|variable|adjustable|intro|introductory|promotional|promo|ongoing|standard|purchase|starting|low|initial|annual|mortgage|loan|interest)[\\s-]+){0,3}";
const JOINS = "(?:(?:is|are|of|from|at|as|low|starting|starts?|between|ranges?|ranging|currently|will|be|then|only|just|an?|variable|fixed|intro|introductory|up|to|for|with|may)\\b[\\s:(]*){0,6}";

const APR_AFTER = new RegExp(`^[\\s(]*${RATE_WORDS}${APR}(?!\\s*(?:of|is|:)?\\s*\\d)`, "i");
const APR_BEFORE = new RegExp(`\\b${APR}\\)?[\\s:(]*${JOINS}$`, "i");
const RATE_AFTER = new RegExp(`^[\\s(]*${RATE_WORDS}(?:interest\\b|rates?\\b(?!\\s+(?:discount|reduction|cut)))`, "i");
const OTHER_AFTER = /^[\s(]*(?:(?:unlimited|instant|bonus|auto-?pay|rate|relationship|loyalty|balance|transfer|origination|foreign|transaction|cash|advance|intro|introductory|upfront|processing|total|minimum|extra|more|annual)[\s-]+){0,3}(?:cash ?back|cash|back|off|down|down ?payment|discounts?|reduction|fees?|bonus|rewards?|points|approval|approved|chance|odds|more|less|higher|lower|faster|online|digital|free|satisfaction|match|utili[sz]ation|ltv|loan-to-value|equity|savings|of)\b/i;
const OTHER_BEFORE = /\b(?:(?:down ?payments?|cash ?back|discounts?|reductions?|bonus|rewards?|deposit|savings?|saves?|earns?|by|equity|utili[sz]ation)\b(?:\s*:|\s+(?:of|is|are|from|up|to|at|as|little|low|an?|extra|only|just|under|over|additional|another)\b)*|fees?(?:\s*:|\s+(?:of|is|are|up to)\b))\s*$/i;
const RATE_BEFORE = /\b(?:rates?|interest|APRs?)\b[^%]{0,60}$|\b(?:as low as|from|start(?:s|ing)? at|at|then)\s*$/i;
const RATE_HINT_AFTER = /^[^%]{0,40}\b(?:for (?:the |your )?(?:first )?\d+[\s-](?:months?|billing)|on (?:all |new |your )?(?:purchases|balance transfers|transfers)|interest|financing|loans?|mortgages?)\b/i;
const INTRO_AFTER = /^\s*(?:[\w-]+\s+){0,2}intro(?:ductory)?\b/i;
const INTRO_BEFORE = /\bintro(?:ductory)?\b:?\s+(?:[\w-]+:?\s+){0,3}$/i;
const PROMO_AFTER = /^[^%]{0,40}\bfor (?:the |your |a )?(?:first |full )?(?:\d+|six|nine|twelve|fifteen|eighteen)[\s-](?:months?|billing)|^\s*(?:promotional|promo|teaser)\b/i;
const PROMO_BEFORE = /\b(?:promotional|promo|teaser)\s+(?:(?:rate|APR|offer|of|is)\s+){0,3}$/i;

const lastSentence = (text: string) => text.slice(Math.max(...[...text.matchAll(/[.!?](?=\s)|\n/g)].map((match) => match.index + 1), 0));
const firstSentence = (text: string) => text.split(/[.!?](?=\s|$)|\n/, 1)[0];

export function scanPercents(original: string): ScannedPercent[] {
  const text = plain(original);
  const numbers = [...text.matchAll(NUMBER)].map((match) => ({ value: Number(match[1]), index: match.index, end: match.index + match[0].length }));

  const groups: (typeof numbers)[] = [];
  for (const number of numbers) {
    const last = groups.at(-1)?.at(-1);
    const gap = last && text.slice(last.end, number.index);
    const between = last && /\bbetween\s+$/i.test(text.slice(0, last.index));
    const joined = gap && new RegExp(`^\\s*(?:APR\\s*)?(?:-|to|through${between ? "|and" : ""})\\s*$`, "i").test(gap);
    if (joined) groups.at(-1)!.push(number);
    else groups.push([number]);
  }

  let labelEnd = 0; // Where the previous group's own label stops, so "6.41% APR, 6.25%" does not share it.
  return groups.flatMap((group, position) => {
    const [first, last] = [group[0], group.at(-1)!];
    const following = text.slice(last.end, groups[position + 1]?.[0].index);
    const before = lastSentence(text.slice(labelEnd, first.index));
    const after = firstSentence(following);

    const aprLabel = APR_AFTER.exec(following)?.[0];
    const rateLabel = aprLabel ? undefined : RATE_AFTER.exec(after)?.[0];
    const counted = !aprLabel && !rateLabel && (OTHER_AFTER.test(after) || OTHER_BEFORE.test(before));
    const labelledApr = !counted && Boolean(aprLabel || (!rateLabel && APR_BEFORE.test(before)));
    const isRate = !counted && (labelledApr || Boolean(rateLabel) || (last.value < 50 && (RATE_BEFORE.test(before) || RATE_HINT_AFTER.test(after))));
    const labelledIntro = INTRO_AFTER.test(after) || INTRO_BEFORE.test(before);
    const label = aprLabel ?? rateLabel ?? "";
    labelEnd = last.end + label.length;

    return group.map((number): ScannedPercent => {
      const end = number === last ? labelEnd : number.end;
      return {
        value: number.value, index: number.index, end, text: original.slice(number.index, end), group: position,
        kind: isRate ? "rate" : "other", labelledApr,
        interestRate: Boolean(rateLabel) || (!labelledApr && /\binterest rates?\b[^%]*$/i.test(before)),
        labelledIntro,
        promotional: isRate && (last.value === 0 || labelledIntro || PROMO_AFTER.test(after) || PROMO_BEFORE.test(before)),
      };
    });
  });
}

/** Rates only, with a range joined into one entry that quotes all of it. */
export function scanRates(original: string): (ScannedPercent & { values: number[] })[] {
  const byGroup = Map.groupBy(scanPercents(original).filter((mention) => mention.kind === "rate"), (mention) => mention.group);
  return [...byGroup.values()].map((mentions) => {
    const [first, last] = [mentions[0], mentions.at(-1)!];
    return { ...first, end: last.end, text: original.slice(first.index, last.end), values: mentions.map((mention) => mention.value) };
  });
}
