/** One matcher per fixed rule. Owned by A1. The rule list in core/catalogue.ts says what each one looks for. */
import type { CheckInput } from "../../core/types";
import type { Matcher, RuleMatch } from "./index";
import { scanRates } from "./percents";
import { findSpans, isNegated, plain, sentenceAt, type Span } from "./text";

const FIELDS = ["body", "disclosures"] as const;
type Field = (typeof FIELDS)[number];
type Found = Span & { location: Field };

const everything = (input: CheckInput) => plain(`${input.body}\n${input.disclosures}`);
const find = (input: CheckInput, patterns: RegExp[]): Found[] => FIELDS.flatMap((location) => findSpans(input[location], patterns).map((span) => ({ ...span, location })));
const rates = (input: CheckInput) => FIELDS.flatMap((location) => scanRates(input[location]).map((rate) => ({ ...rate, quote: rate.text, location })));
const affirmed = (input: CheckInput) => (span: Found) => !isNegated(plain(input[span.location]), span.index);
const missing = (explanation: string, suggestedFix?: string): RuleMatch[] => [{ location: "whole", quote: "", explanation, ...(suggestedFix && { suggestedFix }) }];
const match = ({ location, quote }: { location: Field; quote: string }, explanation: string, suggestedFix?: string): RuleMatch => ({ location, quote, explanation, ...(suggestedFix && { suggestedFix }) });
const list = (parts: string[]) => parts.join(" or ");

// Loans and mortgages ---------------------------------------------------------

const loanRateNotApr: Matcher = (input) => rates(input)
  .filter((rate, _, all) => {
    if (rate.labelledApr) return false;
    // Reg Z allows the interest rate beside the APR, as in "6.25% interest rate, 6.41% APR".
    const sentence = sentenceAt(input[rate.location], rate.index);
    const besideApr = all.some((other) => other.labelledApr && other.location === rate.location && sentenceAt(input[other.location], other.index) === sentence);
    return !(rate.interestRate && besideApr);
  })
  .map((rate) => match(rate, `"${rate.quote}" is used as a rate but is not called an APR.`));

const PERIOD = "(?:\\d+(?:\\.\\d+)?|two|three|five|ten|fifteen|twenty|thirty)";
const PAYMENT_AMOUNT = [
  /\$\d[\d,.]*\d?\s*(?:\/|per|a|each|every)\s*(?:mo|month|week)\b/i,
  /\bpayments?\s+(?:(?:of|from|as|low|starting|at|only|just|are|is|under|around|about|for)\s+){1,3}\$\d[\d,]*(?:\.\d+)?/i,
  /\$\d[\d,]*(?:\.\d+)?\s+(?:monthly|weekly|bi-?weekly)(?:\s+payments?)?\b/i,
];
const PAYMENT_COUNT = [
  /\b\d+\s+(?:(?:equal|fixed|monthly|weekly|bi-?weekly|easy|low)\s+){0,3}(?:payments|installments)\b/i,
  new RegExp(`\\b${PERIOD}[\\s-](?:month|year)[\\s-](?:(?:fixed|adjustable|variable|personal|repayment|home)[\\s-](?:rate[\\s-])?)?(?:loans?|terms?|mortgages?|repayment|financing|rate)\\b`, "i"),
  new RegExp(`\\b(?:terms?|repay\\w*|pay (?:it |your loan )?(?:back|off))\\b[^.!?\\n$%]{0,25}?\\b${PERIOD}(?:\\s*(?:to|-)\\s*\\d+)?\\s+(?:months|years)\\b`, "i"),
  new RegExp(`\\bover\\s+${PERIOD}\\s+(?:months|years)\\b`, "i"),
  new RegExp(`\\b${PERIOD}\\s+(?:months|years)\\s+to\\s+(?:re)?pay\\b`, "i"),
];
const OTHER_TRIGGERS = [
  /\$[1-9][\d,]*\s+down\b/i,
  /(?<![\d.])(?!0+(?:\.0+)?\s*%)\d+(?:\.\d+)?\s*%\s+down\b/i,
  /\bdown ?payments?\s+(?:of|from|as low as)\s+(?:\$[1-9][\d,]*|[1-9][\d.]*\s*%)/i,
  /\bfinance charges?\s+(?:of|is|from)\s+\$?\d[\d,.]*\d?/i,
  /\$\d[\d,]*(?:\.\d+)?\s+(?:in|of|total)\s+(?:interest|finance charges?)\b/i,
];
const loanTriggerTerms: Matcher = (input) => {
  const [trigger] = find(input, [...PAYMENT_AMOUNT, ...PAYMENT_COUNT, ...OTHER_TRIGGERS]);
  if (!trigger) return [];
  const has = (patterns: RegExp[]) => find(input, patterns).length > 0;
  const gaps = [
    ...(rates(input).some((rate) => rate.labelledApr) ? [] : ["the APR"]),
    ...(has(PAYMENT_AMOUNT) ? [] : ["the payment amount"]),
    ...(has(PAYMENT_COUNT) ? [] : ["the number of payments or the repayment period"]),
  ];
  return gaps.length ? [match(trigger, `"${trigger.quote}" means the full loan terms are required, but the ad does not state ${list(gaps)}.`)] : [];
};

const ADJUSTABLE = [/\b(?:variable|adjustable)[\s-]+(?:(?:interest|mortgage|loan)\s+)?(?:rates?|APRs?|interest)\b/i, /\b(?:rates?|APRs?)\s+(?:is|are)\s+(?:variable|adjustable)\b/i, /\d%\s+variable\b/i, /\bARMs?\b/];
const MAY_RISE = /\b(?:may|can|could|might|will)\s+(?:(?!not\b)\w+\s+){0,3}?(?:increase|rise|go up|adjust upwards?)\b|\bsubject to (?:an )?increase/i;
const mayRise = (input: CheckInput) => MAY_RISE.test(everything(input));
const loanRateMayRise: Matcher = (input) => {
  const [first] = find(input, ADJUSTABLE);
  return first && !mayRise(input) ? [match(first, "The ad mentions a rate that can change but never says it may increase.")] : [];
};

// Mortgage --------------------------------------------------------------------

const STATED_PERIOD = new RegExp(`\\b(?:${PERIOD}|one|four|six|seven)[\\s-](?:months?|years?)\\b|\\byears?\\s+(?:${PERIOD}|one|four|six|seven)\\b`, "i");
const mortgageFixed: Matcher = (input) => {
  if (!find(input, ADJUSTABLE).length) return [];
  return find(input, [/\bfixed(?:[\s-]+(?:interest\s+)?(?:rates?|APRs?|payments?))?\b(?![\s-]+income)/i])
    .filter((span) => !(mayRise(input) && STATED_PERIOD.test(sentenceAt(plain(input[span.location]), span.index))))
    .map((span) => match(span, `"${span.quote}" appears in an ad for a rate that can change, without saying how long it lasts and that it may increase.`));
};

const mortgageGovernment: Matcher = (input) => find(input, [
  /\b(?:government|federal(?:ly)?|HUD|FHA|VA|USDA)[\s-]+(?:approved|backed|endorsed|sponsored|insured|supported|guaranteed|certified)(?:\s+(?:loans?|mortgages?|programs?))?\b/i,
  /\b(?:government|federal)\s+(?:(?:loan|mortgage|housing|relief|assistance|refinance|home)\s+){0,2}(?:program|loan|mortgage|relief|assistance)s?\b/i,
  /\b(?:approved|backed|endorsed|sponsored|insured|supported)\s+by\s+(?:the\s+)?(?:(?:U\.?S\.?|federal)\s+)?(?:government|HUD|FHA)\b/i,
]).filter((span) => !/(?:\b(?:not|never|nor|cannot)\b|n't\b)[^.!?;:\n]{0,50}$/i.test(plain(input[span.location]).slice(0, span.index)))
  .map((span) => match(span, `"${span.quote}" suggests that the government backs or endorses this loan.`));

const mortgageDebtErased: Matcher = (input) => find(input, [
  /\b(?:eliminat(?:e|es|ed|ing)|wip(?:e|es|ed|ing)\s+(?:out|away)|eras(?:e|es|ed|ing)|forgiv(?:e|es|en|ing)|cancel(?:s|ed|ing)?|get(?:ting)? rid of|say goodbye to)\b[^.!?\n]{0,30}?\bdebts?\b/i,
  /\bdebts?\s+(?:(?:is|are|gets?|will|be|simply|just|completely)\s+){0,3}(?:disappears?|vanish(?:es)?|gone|forgiven|erased|eliminated|cancelled|canceled|wiped (?:out|away))\b/i,
  /\bdebt\s+(?:elimination|forgiveness)\b/i,
  /\bdebt[\s-]free\b/i,
]).filter(affirmed(input)).map((span) => match(span, `"${span.quote}" promises that debt goes away, but a mortgage only moves it into a new loan.`));

// Credit cards ----------------------------------------------------------------

const FEE_STATED = /\b(?:no|zero|without an?)\s+annual (?:membership )?fees?\b|\bannual (?:membership )?fee\b[^.!?\n]{0,20}?\$\s?\d|\$\s?\d[\d,.]*[^.!?\n]{0,12}?\bannual (?:membership )?fee\b/i;
const cardTermsMissing: Matcher = (input) => {
  const stated = rates(input);
  const words = find(input, [/\b(?:(?:no|zero|\$\d+)\s+)?annual (?:membership )?fees?\b/i, /\bfinance charges?\b/i, /\bAPRs?\b/i, /\bannual percentage rates?\b/i, /\b(?:no|zero)\s+interest\b/i]);
  const position = (span: Found) => (span.location === "body" ? 0 : 1e6) + span.index;
  const [trigger] = [...stated, ...words].sort((a, b) => position(a) - position(b));
  if (!trigger) return [];
  const gaps = [
    ...(stated.some((rate) => rate.labelledApr && !rate.promotional) ? [] : ["the ongoing APR"]),
    ...(FEE_STATED.test(everything(input)) ? [] : ["the annual fee"]),
  ];
  return gaps.length ? [match(trigger, `"${trigger.quote}" means the main card costs are required, but the ad does not state ${list(gaps)}.`)] : [];
};

const cardIntroLabel: Matcher = (input) => rates(input)
  .filter((rate) => rate.promotional && !rate.labelledIntro)
  .map((rate) => match(rate, `"${rate.quote}" is a promotional rate without "intro" beside it.`));

const DURATION = /\b(?:\d+|six|nine|twelve|fifteen|eighteen)[\s-](?:months?|billing (?:cycles?|periods?)|years?)\b|\b(?:until|till|through|thru|end(?:s|ing)?|expir(?:es|ing))\s+(?:on\s+|in\s+)?(?:the end of\s+)?(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\d)/i;
const cardIntroEnd: Matcher = (input) => {
  const first = rates(input).find((rate) => rate.promotional);
  if (!first) return [];
  const beside = rates(input).filter((rate) => rate.location === first.location);
  const gaps = [
    ...(DURATION.test(plain(input[first.location])) ? [] : ["how long the rate lasts"]),
    ...(beside.some((rate) => rate.labelledApr && !rate.promotional) ? [] : ["what the APR is afterwards"]),
  ];
  const fix = gaps.length === 1 ? `Beside the first mention, say ${gaps[0]}.` : undefined; // Both missing: the rule's own fix covers it.
  return gaps.length ? [match(first, `The copy with "${first.quote}" does not say ${list(gaps)}.`, fix)] : [];
};

// All products ----------------------------------------------------------------

const APPROVAL = [
  /\bpre[\s-]?approv(?:ed|als?|e)\b/i,
  /\bguaranteed\s+(?:(?:loan|credit|card|instant|mortgage)\s+)?approvals?\b/i,
  /\bapprovals?\s+(?:is\s+|are\s+)?guaranteed\b/i,
  /\bguarantees?\s+(?:you(?:r)?\s+)?(?:an?\s+)?approval\b/i,
  /\bguaranteed\s+to\s+(?:be\s+approved|qualify)\b/i,
  /\binstant(?:ly)?\s+(?:(?:loan|credit|card|online)\s+)?(?:approvals?|approved)\b/i,
  /\bapproved\s+(?:instantly|in\s+(?:(?:just|under|only)\s+)?(?:(?:\d+|a few|five|ten)\s+)?(?:seconds|minutes))\b/i,
  /\b(?:everyone|everybody|anyone|all applicants)(?:'s)?\s+(?:(?:is|are|gets?|can|be|will)\s+){0,3}approved\b/i,
  /\b(?:no one|nobody)\s+(?:is|gets|will be)\s+(?:turned down|turned away|denied|declined|rejected)\b/i,
  /\byou(?:'re| are|'ve been| have been)\s+(?:already\s+)?approved\b/i,
  /\b\d+(?:\.\d+)?\s*%\s+(?:(?:approval)(?:\s+(?:odds|rate|chance))?|(?:chance|odds)\s+of\s+(?:approval|being approved))/i,
  /\b\d+(?:\.\d+)?\s*%\s+of\s+(?:our\s+)?(?:\w+\s+)?(?:applicants|people|customers|readers|borrowers)\s+(?:who apply\s+)?(?:are|get|were)\s+approved\b/i,
  /\b\d+\s+(?:out of|in)\s+\d+\s+(?:\w+\s+)?(?:applicants\s+)?(?:are\s+|get\s+)?approved\b/i,
  /\b(?:(?:excellent|great|good|high|very high|outstanding|strong)\s+)?(?:approval (?:odds|chances)|(?:odds|chances?)\s+of\s+(?:approval|being approved|getting approved))\b/i,
];
const approvalSpans = (input: CheckInput) => find(input, APPROVAL).filter(affirmed(input));
const approvalClaim: Matcher = (input) => approvalSpans(input).map((span) => match(span, `"${span.quote}" tells readers they will be approved before anyone has reviewed an application.`));

const feeClaim: Matcher = (input) => find(input, [
  /\b(?:no|zero|\$0|without(?: any)?)\s+(?:(?:hidden|surprise|extra|additional|sneaky|origination|application|upfront|up-front|loan|other)\s+)*(?:fees?|charges)\b(?!\s+to\s+(?:check|see|prequalify))/i,
  /\bno\s+hidden\s+costs?\b/i,
  /\bfee[\s-]free\b/i,
  /\bfree\s+of\s+(?:any\s+)?fees\b/i,
]).map((span) => match(span, `"${span.quote}" is untrue if any fee applies, including one taken from the loan amount.`));

const near = (a: number, b: number) => Math.abs(a - b) < 0.0005;
const rateNotInLibrary: Matcher = (input) => {
  const current = input.rates.flatMap((rate) => rate.percents);
  return rates(input).filter((rate) => rate.values.some((value) => !current.some((known) => near(known, value)))).map((rate) => {
    const isIntro = (entry: CheckInput["rates"][number]) => /\bintro/i.test(`${entry.label} ${entry.display}`);
    const sameSort = input.rates.filter((entry) => isIntro(entry) === rate.promotional);
    const options = (sameSort.length ? sameSort : input.rates).map((entry) => entry.display);
    if (!options.length) return match(rate, `"${rate.quote}" cannot be confirmed: the library has no rate for this product.`, "Ask the compliance lead to add the rate to the library, or remove it.");
    return match(rate, `"${rate.quote}" does not match a current rate for this product.`, `Use the current rate: ${list(options)}.`);
  });
};

const superlative: Matcher = (input) => {
  const approvals = approvalSpans(input);
  return find(input, [
    /\b(?:lowest|cheapest|best)[\s-]+(?:(?:possible|available|personal|credit|card|mortgage|home|loan|interest|cash|back|online|overall|value)\s+){0,3}(?:rates?|APRs?|fees?|prices?|payments?|costs?|loans?|cards?|mortgages?|deals?|offers?|lenders?|rewards?|terms)\b(?!\s+(?:requires?|(?:is|are)\s+(?:reserved|for|only|available)|reserved))/i,
    /#\s?1(?![\d,])/,
    /\b(?:number one|no\. 1)\b/i,
    /\b(?:unbeatable|unmatched)\b/i,
    /(?<!\b(?:government|federally|VA|FHA)[\s-])\bguaranteed\b/i,
  ])
    .filter(affirmed(input))
    .filter((span) => !approvals.some((claim) => claim.location === span.location && span.index < claim.index + claim.quote.length && claim.index < span.index + span.quote.length))
    .map((span) => match(span, `"${span.quote}" is a claim that needs evidence, and the ad gives none.`));
};

const CREDIT_SAFE = [
  /\b(?:(?:(?:pre-?qualifying|checking|applying|it|this|that)\s+)?(?:won't|will not|doesn't|does not|never|cannot|can't)|no|without|zero)\s+(?:[\w']+\s+){0,3}?(?:affect\w*|impact\w*|hurt\w*|harm\w*|lower\w*|effect|damag\w*|ding\w*|touch\w*)\s+(?:(?:on|to|your|you|a|the|my)\s+){0,3}credit\b(?:\s+(?:score|rating|report|history)s?\b)?/i,
  /\b(?:no|zero)\s+credit(?:\s+score)?\s+(?:impact|effect|damage)\b/i,
];
const HARD_CHECK = [/\bhard\s+(?:(?:credit)\s+)?(?:inquir(?:y|ies)|enquir(?:y|ies)|pulls?|checks?|search)\b/i];
const creditScoreClaim: Matcher = (input) => {
  if (find(input, HARD_CHECK).some(affirmed(input))) return [];
  return find(input, CREDIT_SAFE).slice(0, 1).map((span) => match(span, "The ad does not say that a full application may involve a hard credit inquiry."));
};

const PREQUAL_LIMIT = /\bnot\s+(?:an?\s+)?(?:commitment|guarantee|offer|promise)\b|\b(?:does not|doesn't|not)\s+guarantee|\bsubject to\s+(?:[\w-]+\s+){0,3}approval\b/i;
const prequalDisclaimer: Matcher = (input) => {
  if (PREQUAL_LIMIT.test(everything(input))) return [];
  return find(input, [/\bpre[\s-]?qualif(?:y|ied|ies|ying|ications?)\b/i]).slice(0, 1)
    .map((span) => match(span, "The ad mentions prequalifying but does not say it is not a commitment to lend."));
};

const nmlsMissing: Matcher = (input) => (/\bNMLS\b[^\d\n]{0,20}\d/i.test(everything(input)) ? [] : missing("The ad has no NMLS ID."));

const urgency: Matcher = (input) => find(input, [
  /\bact (?:now|fast|today)\b/i, /\blast chance\b/i, /\bfinal hours\b/i, /\bhurry\b/i, /\btime is running out\b/i, /\bbefore it's too late\b/i,
  /\b(?:expires?|ends?|ending)\s+(?:tonight|today|at midnight)\b/i,
  /\bonly\s+(?:(?:a few|\d+|\w+)\s+)?(?:hours|minutes)\s+(?:left|remaining)\b/i,
]).map((span) => match(span, `"${span.quote}" pushes people to decide quickly.`));

// Channel and source ----------------------------------------------------------

const PAID = [
  /(?<!\byou\s)(?<!\byou'll\s)(?<!\byou can\s)\b(?:earns?|receives?|gets?|makes?)\s+(?:(?!no\b)[\w']+\s+){0,4}?(?:commissions?|compensation|(?:referral|affiliate)\s+fees?|money)\b/i,
  /\b(?:we|i|this (?:site|page|post|blog))(?:'re|'m|\s+(?:are|am|is|get|gets|may be|may get))\s+(?:\w+\s+)?(?:paid|compensated)\b/i,
  /\bpays?\s+(?:us|me)\b/i,
  /\bpaid\s+(?:ad|advertisement|partnership|partner|post|endorsement|promotion|for by)\b/i,
  /\bsponsored\s+by\b/i,
  /(?<!\w)#(?:ad|sponsored)\b/i,
];
const affiliateDisclosure: Matcher = (input) => {
  if (find(input, PAID).some(affirmed(input))) return [];
  const [vague] = find(input, [/\baffiliate\s+(?:links?|partners?|disclosure|site)\b/i, /\bpartner\s+links?\b/i]);
  return vague
    ? [match(vague, `"${vague.quote}" does not say in plain words that the partner is paid.`)]
    : missing("The page does not say that the partner is paid for recommending ClearPath.");
};

const OPT_OUT = /\bunsubscribe\b|\bopt(?:ing)?[\s-]?out\b|\bstop receiving\b|\b(?:manage|update|change)\s+(?:your\s+)?(?:email\s+)?preferences\b/i;
const POSTAL = [
  /\bP\.?\s?O\.?\s+Box\s+\d+/i,
  /\b[A-Z]{2},?\s+\d{5}(?:-\d{4})?\b/,
  /\b[A-Z]\d[A-Z]\s?\d[A-Z]\d\b/,
  /\b\d+\s+(?:[A-Z0-9][\w.]*\s+){1,4}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Way|Parkway|Pkwy|Place|Pl|Court|Ct)\b/,
];
const emailOptOut: Matcher = (input) => {
  const text = everything(input);
  const optOut = OPT_OUT.test(text);
  const address = POSTAL.some((pattern) => pattern.test(text));
  if (optOut && address) return [];
  if (optOut) return missing("The email has no postal address.", "Add ClearPath's postal address.");
  if (address) return missing("The email does not say how to unsubscribe.", "Add an unsubscribe link.");
  return missing("The email has no unsubscribe wording and no postal address.");
};

const smsOptOut: Matcher = (input) =>
  /\b(?:reply|text|txt|send|respond)\s+(?:with\s+)?["']?(?:stop|end|cancel|quit|unsubscribe)\b|\bstop["']?\s*(?:to|=|2)\s*(?:opt|end|cancel|quit|stop|unsub)|\bopt[\s-]?out\b|\bunsubscribe\b/i.test(everything(input))
    ? [] : missing("The text does not say how to stop messages.");

export const MATCHERS: Record<string, Matcher> = {
  "loan-rate-not-apr": loanRateNotApr,
  "loan-trigger-terms": loanTriggerTerms,
  "loan-rate-may-rise": loanRateMayRise,
  "mortgage-fixed": mortgageFixed,
  "mortgage-government": mortgageGovernment,
  "mortgage-debt-erased": mortgageDebtErased,
  "card-terms-missing": cardTermsMissing,
  "card-intro-label": cardIntroLabel,
  "card-intro-end": cardIntroEnd,
  "approval-claim": approvalClaim,
  "fee-claim": feeClaim,
  "rate-not-in-library": rateNotInLibrary,
  superlative,
  "credit-score-claim": creditScoreClaim,
  "prequal-disclaimer": prequalDisclaimer,
  "nmls-missing": nmlsMissing,
  urgency,
  "affiliate-disclosure": affiliateDisclosure,
  "email-opt-out": emailOptOut,
  "sms-opt-out": smsOptOut,
};
