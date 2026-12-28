/**
 * The rule list. Owned by F1 as data; A1 writes the matching logic for kind "fixed", A2 prompts with kind "judgement".
 *
 * basis "read":   we read this source on 2026-12-28 (see the findings doc).
 * basis "policy": an assumed ClearPath house rule. Shown as "ClearPath policy", never as law.
 *
 * This is a product rule set, not legal advice.
 */
import type { Channel, Product, Severity, Source } from "./types";

export interface Rule {
  id: string;
  name: string;
  kind: "fixed" | "judgement";
  severity: Severity;
  /** Omitted means it applies to all. */
  products?: Product[];
  channels?: Channel[];
  sources?: Source[];
  basis: "read" | "policy";
  citation: string;
  url?: string;
  /** What triggers the finding. A1 implements this; A2 sends it to the model. */
  when: string;
  /** Default suggested fix. */
  fix: string;
}

const LOANS: Product[] = ["personal_loan", "mortgage_prequal"];
const Z24 = "https://www.consumerfinance.gov/rules-policy/regulations/1026/2026-04-08/24/";
const Z16 = "https://www.consumerfinance.gov/rules-policy/regulations/1026/2026-04-08/16/";
const REG_N = "https://www.law.cornell.edu/cfr/text/12/1014.3";
const ENDORSE = "https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking?mode=jqm";
const CFR_255 = "https://www.ecfr.gov/current/title-16/chapter-I/subchapter-B/part-255";
const CAN_SPAM = "https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business";
const CREDIT_KARMA = "https://www.ftc.gov/news-events/news/press-releases/2022/09/ftc-takes-action-stop-credit-karma-tricking-consumers-allegedly-false-pre-approved-credit-offers";
const LENDING_CLUB = "https://www.ftc.gov/news-events/news/press-releases/2021/07/lendingclub-agrees-pay-18-million-settle-ftc-charges";
const REG_B = "https://www.gtlaw.com/en/insights/2026/5/cfpb-final-rule-revises-ecoa-framework-narrows-disparate-impact-and-discouragement-standards";

export const CATALOGUE: Rule[] = [
  // Loans and mortgages
  { id: "loan-rate-not-apr", name: "Rate not stated as APR", kind: "fixed", severity: "high", products: LOANS, basis: "read", citation: "Reg Z 1026.24(c)", url: Z24,
    when: "A percentage is used as an interest rate without \"APR\" or \"annual percentage rate\" beside it. Ignore cash back, discounts and down payments.",
    fix: "State the rate as an annual percentage rate (APR)." },
  { id: "loan-trigger-terms", name: "Repayment terms missing", kind: "fixed", severity: "high", products: LOANS, basis: "read", citation: "Reg Z 1026.24(d)", url: Z24,
    when: "The ad states a down payment, payment amount, number of payments, repayment period or finance charge, but not both the APR and the repayment terms.",
    fix: "Add the APR and the full repayment terms, and any down payment." },
  { id: "loan-rate-may-rise", name: "Variable rate not explained", kind: "fixed", severity: "medium", products: LOANS, basis: "read", citation: "Reg Z 1026.24(c)", url: Z24,
    when: "The ad mentions a variable or adjustable rate and never says that it may increase.",
    fix: "Say that the rate may increase after the loan is made." },
  // Mortgage
  { id: "mortgage-fixed", name: "\"Fixed\" used for a rate that can change", kind: "fixed", severity: "high", products: ["mortgage_prequal"], basis: "read", citation: "Reg Z 1026.24(i)(1)", url: Z24,
    when: "\"Fixed\" appears in an ad that also mentions an adjustable or variable rate.",
    fix: "Remove \"fixed\", or state how long the rate is fixed and that it can increase afterwards." },
  { id: "mortgage-government", name: "Implied government backing", kind: "fixed", severity: "high", products: ["mortgage_prequal"], basis: "read", citation: "Reg Z 1026.24(i)(3); Reg N 1014.3(n)", url: REG_N,
    when: "Phrases such as \"government loan program\", \"government approved\" or \"federally endorsed\".",
    fix: "Remove the claim unless the loan is government-backed and compliance has confirmed it." },
  { id: "mortgage-debt-erased", name: "Promise to erase debt", kind: "fixed", severity: "high", products: ["mortgage_prequal"], basis: "read", citation: "Reg Z 1026.24(i)(5)", url: Z24,
    when: "The ad says the mortgage eliminates, wipes out, erases or forgives debt.",
    fix: "Describe paying off other debt with the loan, and do not say that debt goes away." },
  // Credit cards
  { id: "card-terms-missing", name: "Card cost terms missing", kind: "fixed", severity: "high", products: ["credit_card"], basis: "read", citation: "Reg Z 1026.16(b)(1)", url: Z16,
    when: "The ad mentions an APR, finance charge or annual fee, including \"no annual fee\", without the ongoing APR and the annual fee.",
    fix: "State the ongoing variable APR and the annual fee." },
  { id: "card-intro-label", name: "Intro rate not labelled", kind: "fixed", severity: "high", products: ["credit_card"], basis: "read", citation: "Reg Z 1026.16(g)(3)", url: Z16,
    when: "A promotional rate such as \"0% APR\" appears without \"intro\" or \"introductory\" right beside it. Check every mention.",
    fix: "Put \"intro\" beside each promotional rate." },
  { id: "card-intro-end", name: "Intro period or later APR not prominent", kind: "fixed", severity: "high", products: ["credit_card"], basis: "read", citation: "Reg Z 1026.16(g)(4)", url: Z16,
    when: "A promotional rate appears, but the main copy does not give both how long it lasts and the APR afterwards. Having them only in the disclosures still counts as missing.",
    fix: "Beside the first mention, say when the intro rate ends and what the APR is afterwards." },
  // All products
  { id: "approval-claim", name: "Approval claim", kind: "fixed", severity: "high", basis: "read", citation: "FTC v. Credit Karma (2022); Reg N 1014.3(q) for mortgages", url: CREDIT_KARMA,
    when: "\"Pre-approved\", \"guaranteed approval\", \"instant approval\", \"everyone is approved\" or stated approval odds.",
    fix: "Use \"see if you prequalify\", or show evidence that these people are approved." },
  { id: "fee-claim", name: "\"No fees\" claim", kind: "fixed", severity: "high", basis: "read", citation: "FTC v. LendingClub (2021)", url: LENDING_CLUB,
    when: "\"No hidden fees\", \"no fees\", \"zero fees\" or \"fee-free\". \"No annual fee\" on a card belongs to card-terms-missing.",
    fix: "State the actual fees, including any origination fee taken from the loan amount." },
  { id: "rate-not-in-library", name: "Rate does not match the library", kind: "fixed", severity: "high", basis: "policy", citation: "ClearPath policy: approved rates",
    when: "The ad states an APR or interest rate that matches no current rate for this product.",
    fix: "Use the current rate from the rates library." },
  { id: "superlative", name: "Unproven superlative", kind: "fixed", severity: "medium", basis: "policy", citation: "ClearPath policy: claims need evidence",
    when: "\"Lowest rates\", \"best rates\", \"#1\", \"unbeatable\" or \"guaranteed\" outside an approval claim.",
    fix: "Remove the claim, or attach evidence and name the comparison." },
  { id: "credit-score-claim", name: "Credit score impact unclear", kind: "fixed", severity: "medium", basis: "policy", citation: "ClearPath policy: credit checks",
    when: "The ad says checking has no effect on credit score, without saying that a full application may involve a hard inquiry.",
    fix: "Add that continuing to a full application may require a hard credit inquiry." },
  { id: "prequal-disclaimer", name: "Prequalification disclaimer missing", kind: "fixed", severity: "medium", basis: "policy", citation: "ClearPath policy: prequalification",
    when: "The ad mentions prequalifying without saying that it is not a commitment to lend, or is subject to approval.",
    fix: "Add \"Prequalification is not a commitment to lend. Subject to credit approval.\"" },
  { id: "nmls-missing", name: "NMLS ID missing", kind: "fixed", severity: "medium", products: ["mortgage_prequal"], basis: "policy", citation: "ClearPath policy: licence line",
    when: "A mortgage ad has no \"NMLS\" followed by a number.",
    fix: "Add ClearPath's NMLS ID line." },
  { id: "urgency", name: "Pressure wording", kind: "fixed", severity: "low", basis: "policy", citation: "ClearPath policy: tone",
    when: "\"Act now\", \"last chance\", \"expires tonight\" or \"only hours left\".",
    fix: "Remove it, or give the real end date of the offer." },
  // Channel and source
  { id: "affiliate-disclosure", name: "Affiliate disclosure missing or unclear", kind: "fixed", severity: "high", sources: ["affiliate"], basis: "read", citation: "FTC endorsement guidance", url: ENDORSE,
    when: "Affiliate content does not say in plain words that the partner is paid. \"Affiliate link\" alone does not count.",
    fix: "Near the recommendation, add \"We earn a commission if you apply through links on this page.\"" },
  { id: "email-opt-out", name: "Email opt-out missing", kind: "fixed", severity: "high", channels: ["email"], basis: "read", citation: "CAN-SPAM Act", url: CAN_SPAM,
    when: "A marketing email has no unsubscribe wording or no postal address.",
    fix: "Add an unsubscribe link and ClearPath's postal address." },
  { id: "sms-opt-out", name: "Text opt-out missing", kind: "fixed", severity: "high", channels: ["sms"], basis: "policy", citation: "ClearPath policy: text messages",
    when: "A text message does not say how to stop messages.",
    fix: "Add \"Reply STOP to opt out.\"" },
  // Judgement calls, made by the AI and decided by a person
  { id: "misleading-overall", name: "Misleading overall impression", kind: "judgement", severity: "high", basis: "policy", citation: "ClearPath policy: unfair or deceptive claims",
    when: "A reasonable reader would come away believing something untrue about cost, eligibility, speed or benefits.",
    fix: "Rewrite the claim so the main message is accurate without the fine print." },
  { id: "disclosure-contradiction", name: "Fine print contradicts the headline", kind: "judgement", severity: "high", basis: "read", citation: "FTC v. LendingClub (2021)", url: LENDING_CLUB,
    when: "The disclosures take back or contradict a claim in the main copy.",
    fix: "Correct the main copy. Fine print cannot repair a false headline." },
  { id: "discouragement", name: "Discourages protected groups", kind: "judgement", severity: "high", basis: "read", citation: "Reg B, as amended July 21, 2026", url: REG_B,
    when: "A statement or image would lead a reasonable person to believe that credit would be denied, or offered on worse terms, because of race, sex, age, religion, national origin, marital status or public assistance income. Choosing an audience is not enough.",
    fix: "Remove the statement or image." },
  { id: "testimonial", name: "Testimonial may mislead", kind: "judgement", severity: "medium", basis: "read", citation: "FTC Endorsement Guides, 16 CFR 255.2(b) and 255.5(a)", url: CFR_255,
    when: "A customer result is presented as typical without support, or a paid endorser is not identified.",
    fix: "State what customers typically experience, and disclose any payment." },
  { id: "image-disclosure", name: "Disclosure hard to read in the image", kind: "judgement", severity: "medium", basis: "policy", citation: "ClearPath policy: clear and prominent",
    when: "Required wording in the image is tiny, low contrast or far from the claim it qualifies.",
    fix: "Make the disclosure larger and place it beside the claim." },
];

/** Rules that apply to this product, channel and source, optionally of one kind. */
export function rulesFor(input: { product: Product; channel: Channel; source: Source }, kind?: Rule["kind"]): Rule[] {
  return CATALOGUE.filter((rule) =>
    (!kind || rule.kind === kind) &&
    (!rule.products || rule.products.includes(input.product)) &&
    (!rule.channels || rule.channels.includes(input.channel)) &&
    (!rule.sources || rule.sources.includes(input.source)));
}
/** Looks up a rule for display. An unknown id (a retired rule) returns a placeholder, so old records still render. */
export function getRule(id: string): Rule {
  return CATALOGUE.find((rule) => rule.id === id)
    ?? { id, name: "Retired rule", kind: "fixed", severity: "low", basis: "policy", citation: "No longer in the rule list", when: "", fix: "" };
}
