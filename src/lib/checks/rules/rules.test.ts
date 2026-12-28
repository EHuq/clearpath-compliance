import { describe, expect, it } from "vitest";
import { CATALOGUE } from "../../core/catalogue";
import type { CheckInput, Product, Rate } from "../../core/types";
import { findPercents, matchRates, MATCHERS, runRules } from "./index";

const rate = (id: string, product: Product, percents: number[], display: string): Rate => ({ id, product, label: display, percents, display, updatedBy: "Ruth", updatedAt: new Date(0) });
const RATES = [
  rate("loan_apr", "personal_loan", [8.99, 29.99], "8.99% to 29.99% APR"),
  rate("card_apr", "credit_card", [19.99, 28.99], "19.99% to 28.99% variable APR"),
  rate("card_intro", "credit_card", [0], "0% intro APR for 15 months"),
  rate("mortgage_30yr", "mortgage_prequal", [6.25, 6.41], "6.25% interest rate, 6.41% APR"),
];
type Ad = Partial<CheckInput>;
const ad = (over: Ad): CheckInput => {
  const product = over.product ?? "personal_loan";
  return { product, channel: "web", source: "internal", body: "", disclosures: "", rates: RATES.filter((entry) => entry.product === product), ...over };
};
const quotes = (id: string, over: Ad) => runRules(ad(over)).filter((finding) => finding.ruleId === id).map((finding) => finding.quote);

const card: Ad = { product: "credit_card" };
const home: Ad = { product: "mortgage_prequal" };
const CARD_OK = "0% intro APR for 15 months, then 19.99% to 28.99% variable APR. No annual fee.";

/** For each rule: ads that break it with the expected quotes, and ads that do not. */
const CASES: Record<string, { bad: [Ad, string[]][]; good: Ad[] }> = {
  "loan-rate-not-apr": {
    bad: [[{ body: "Rates as low as 8.99%." }, ["8.99%"]], [{ body: "Borrow at 8.99% interest." }, ["8.99% interest"]], [{ body: "Rates from 8.99% to 29.99%." }, ["8.99% to 29.99%"]]],
    good: [{ body: "From 8.99% to 29.99% APR." }, { body: "APRs from 8.99%." }, { body: "An annual percentage rate of 8.99%." }, { body: "Get 2% cash back and 10% off." }, { ...home, body: "6.25% interest rate, 6.41% APR." }],
  },
  "loan-trigger-terms": {
    bad: [[{ body: "Only $199 a month." }, ["$199 a month"]], [{ body: "Take 36 months to repay. 8.99% APR." }, ["36 months to repay"]], [{ ...home, body: "Buy with 5% down." }, ["5% down"]], [{ ...home, body: "Our 30-year mortgage is here." }, ["30-year mortgage"]]],
    good: [{ body: "Only $317.95 a month.", disclosures: "$10,000 at 8.99% APR is repaid in 36 monthly payments of $317.95." }, { ...home, body: "Buy with 0% down." }, { body: "One simple payment. Borrow up to $40,000." }],
  },
  "loan-rate-may-rise": {
    bad: [[{ body: "Choose a variable rate." }, ["variable rate"]], [{ ...home, body: "Ask about a 5/1 ARM." }, ["ARM"]], [{ body: "A variable rate that will not increase this year." }, ["variable rate"]]],
    good: [{ body: "Choose a variable rate.", disclosures: "The rate may increase after closing." }, { body: "Put an arm around your budget." }],
  },
  "mortgage-fixed": {
    bad: [[{ ...home, body: "Start with a fixed rate, then an adjustable rate." }, ["fixed rate"]]],
    good: [{ ...home, body: "A 30-year fixed rate." }, { ...home, body: "Adjustable rate mortgage. The rate is fixed for the first five years. After that it may increase." }],
  },
  "mortgage-government": {
    bad: [[{ ...home, body: "A government approved program." }, ["government approved program"]], [{ ...home, body: "Join the new government loan program." }, ["government loan program"]], [{ ...home, body: "Federally endorsed." }, ["Federally endorsed"]]],
    good: [{ ...home, body: "ClearPath is not affiliated with or endorsed by the government." }, { ...home, body: "Bring a government ID." }],
  },
  "mortgage-debt-erased": {
    bad: [[{ ...home, body: "Wipe out your debt today." }, ["Wipe out your debt"]], [{ ...home, body: "Watch your debt disappear." }, ["debt disappear"]]],
    good: [{ ...home, body: "Pay off other debt with one loan. This does not eliminate debt." }],
  },
  "card-terms-missing": {
    bad: [[{ ...card, body: "No annual fee." }, ["No annual fee"]], [{ ...card, body: "0% intro APR for 15 months. No annual fee." }, ["0% intro APR"]], [{ ...card, body: "19.99% to 28.99% variable APR." }, ["19.99% to 28.99% variable APR"]]],
    good: [{ ...card, body: CARD_OK }, { ...card, body: "2% cash back every day." }, { ...card, body: "No annual fee.", disclosures: "The ongoing APR is 19.99% to 28.99% variable." }],
  },
  "card-intro-label": {
    bad: [[{ ...card, body: "0% APR on travel." }, ["0% APR"]], [{ ...card, body: "0% intro APR on purchases. 0% APR on transfers." }, ["0% APR"]]],
    good: [{ ...card, body: CARD_OK }, { ...card, body: "An introductory rate of 0%." }, { ...card, body: "0% foreign transaction fees." }],
  },
  "card-intro-end": {
    bad: [[{ ...card, body: "0% intro APR.", disclosures: CARD_OK }, ["0% intro APR"]], [{ ...card, body: "0% intro APR for 15 months." }, ["0% intro APR"]]],
    good: [{ ...card, body: CARD_OK }, { ...card, body: "19.99% to 28.99% variable APR." }],
  },
  "approval-claim": {
    bad: [[{ body: "You're pre-approved!" }, ["pre-approved"]], [{ body: "Guaranteed approval. Everyone is approved." }, ["Guaranteed approval", "Everyone is approved"]], [{ body: "Get instant approval with 95% approval odds." }, ["instant approval", "95% approval odds"]]],
    good: [{ body: "See if you prequalify. Subject to approval." }, { body: "Prequalification does not guarantee approval. Approval is not guaranteed." }],
  },
  "fee-claim": {
    bad: [[{ body: "No hidden fees. Zero fees. Fee-free." }, ["No hidden fees", "Zero fees", "Fee-free"]]],
    good: [{ ...card, body: "No annual fee." }, { body: "An origination fee of 3% applies." }],
  },
  "rate-not-in-library": {
    bad: [[{ body: "From 7.49% APR." }, ["7.49% APR"]], [{ ...card, body: "18.99% to 27.99% variable APR" }, ["18.99% to 27.99% variable APR"]], [{ body: "8.99% APR", rates: [] }, ["8.99% APR"]]],
    good: [{ body: "8.99% to 29.99% APR, 3% origination fee, 10% off." }, { ...card, body: CARD_OK }],
  },
  superlative: {
    bad: [[{ body: "The lowest rates from the #1 lender. Guaranteed savings." }, ["lowest rates", "#1", "Guaranteed"]], [{ body: "Unbeatable. Best personal loan rates." }, ["Unbeatable", "Best personal loan rates"]]],
    good: [{ body: "Guaranteed approval." }, { body: "Find what is best for you. Savings are not guaranteed." }, { body: "The lowest rates require excellent credit. Suite #100." }],
  },
  "credit-score-claim": {
    bad: [[{ body: "Checking won\u2019t affect your credit score." }, ["Checking won\u2019t affect your credit score"]], [{ body: "See your rate with no impact to your credit. No hard pull." }, ["no impact to your credit"]]],
    good: [{ body: "Checking won't hurt your credit score, but a full application may require a hard credit inquiry." }, { body: "Good credit matters." }],
  },
  "prequal-disclaimer": {
    bad: [[{ body: "Prequalify today. Prequalifying is quick." }, ["Prequalify"]]],
    good: [{ body: "Prequalify today.", disclosures: "Not a commitment to lend." }, { body: "Pre-qualify now, subject to credit approval." }, { body: "Apply today." }],
  },
  "nmls-missing": { bad: [[{ ...home, body: "Home loans." }, [""]]], good: [{ ...home, body: "Home loans.", disclosures: "NMLS ID #000000" }, { body: "Personal loans." }] },
  urgency: { bad: [[{ body: "Act now! Last chance. Expires tonight, only 3 hours left." }, ["Act now", "Last chance", "Expires tonight", "only 3 hours left"]]], good: [{ body: "Offer ends January 31, 2027." }] },
  "affiliate-disclosure": {
    bad: [[{ source: "affiliate", body: "This page has an affiliate link." }, ["affiliate link"]], [{ source: "affiliate", body: "We love it." }, [""]], [{ source: "affiliate", body: "We do not earn a commission." }, [""]]],
    good: [{ source: "affiliate", body: "We earn a commission if you apply through links on this page." }, { source: "affiliate", body: "ClearPath pays us when you apply." }, { body: "Our own page." }],
  },
  "email-opt-out": {
    bad: [[{ channel: "email", body: "Hello." }, [""]], [{ channel: "email", body: "Hello.", disclosures: "Unsubscribe" }, [""]]],
    good: [{ channel: "email", body: "Hello.", disclosures: "Unsubscribe. 100 Sample Street, Springfield, IL 62701" }, { body: "Hello." }],
  },
  "sms-opt-out": { bad: [[{ channel: "sms", body: "Don't stop dreaming." }, [""]]], good: [{ channel: "sms", body: "Hi. Reply STOP to opt out." }, { body: "Hi." }] },
};

describe("fixed rules", () => {
  const fixed = CATALOGUE.filter((rule) => rule.kind === "fixed").map((rule) => rule.id);
  it("has a matcher and test ads for every fixed rule", () => {
    expect(Object.keys(MATCHERS).sort()).toEqual([...fixed].sort());
    expect(Object.keys(CASES).sort()).toEqual([...fixed].sort());
  });
  describe.each(Object.entries(CASES))("%s", (id, { bad, good }) => {
    it.each(bad)("flags %j", (input, expected) => { expect(quotes(id, input)).toEqual(expected); });
    it.each(good)("accepts %j", (input) => { expect(quotes(id, input)).toEqual([]); });
  });

  it("copies every quote word for word, and gives the same answer twice", () => {
    for (const [input] of Object.values(CASES).flatMap((entry) => entry.bad)) {
      const full = ad(input);
      for (const finding of runRules(full)) {
        if (finding.quote) expect(full[finding.location as "body" | "disclosures"]).toContain(finding.quote);
        else expect(finding.location).toBe("whole");
        expect(finding.explanation && finding.suggestedFix).toBeTruthy();
      }
      expect(runRules(full)).toEqual(runRules(full));
    }
  });
  it("offers the current rate as the fix", () => {
    const fix = (over: Ad) => runRules(ad(over)).find((finding) => finding.ruleId === "rate-not-in-library")!.suggestedFix;
    expect(fix({ body: "7.49% APR" })).toBe("Use the current rate: 8.99% to 29.99% APR.");
    expect(fix({ ...card, body: "18.99% variable APR" })).toBe("Use the current rate: 19.99% to 28.99% variable APR.");
    expect(fix({ ...card, body: "1.99% intro APR" })).toBe("Use the current rate: 0% intro APR for 15 months.");
  });
  it.each([
    ["intro 0% APR at $1000 yearly ending june 2028!", "The copy with \"0% APR\" does not say what the APR is afterwards."],
    ["0% intro APR, expires 6/30/2028.", "The copy with \"0% intro APR\" does not say what the APR is afterwards."],
    ["0% intro APR until the end of June 2028.", "The copy with \"0% intro APR\" does not say what the APR is afterwards."],
    ["0% intro APR, then 19.99% to 28.99% variable APR.", "The copy with \"0% intro APR\" does not say how long the rate lasts."],
    ["0% intro APR with a happy ending.", "The copy with \"0% intro APR\" does not say how long the rate lasts or what the APR is afterwards."],
  ])("names only the intro terms missing from %s", (body, explanation) => {
    expect(runRules(ad({ ...card, body })).filter((finding) => finding.ruleId === "card-intro-end").map((finding) => finding.explanation)).toEqual([explanation]);
  });
  const lengthMissing = (body: string) => runRules(ad({ ...card, body })).some((finding) => finding.ruleId === "card-intro-end" && finding.explanation.includes("how long"));
  it.each([
    "from january to june", "January\u2013June", "Jan. through Jun. 2027", "from January 1 to June 30, 2027", "between January and June", "from 1/1/2027 to 6/30/2027", "from 1 January to 30 June", "now through June",
    "for 12 months", "for the first 12 billing cycles", "for twelve months", "for 15 mos.", "for your first year", "for a full year", "for 1 year", "for 90 days", "during the first six months",
    "until June", "til June 2028", "until 6/30/28", "until the end of 2027", "through mid-June", "thru June 30th", "ending June 2028", "ends on June 30", "expires June 30", "valid to 30 June",
  ])("reads the length of an intro rate: %s", (period) => {
    expect(lengthMissing(`0% intro APR ${period}!`)).toBe(false);
    expect(quotes("card-intro-label", { ...card, body: `1.99% APR ${period}!` }).length).toBe(period.startsWith("during") ? 0 : 1);
  });
  it("reads a length before the rate", () => { expect(lengthMissing("A 15-month intro offer: 0% APR.")).toBe(false); });
  it.each(["on travel in June", "in 3 easy steps", "through marketing partners", "with a happy ending", "with 24/7 support", "and decisions in 2 days", "from a lender with 20 years behind it", "through 2 simple forms"])("does not mistake other words for a length: %s", (words) => {
    expect(lengthMissing(`0% intro APR ${words}.`)).toBe(true);
  });
  it("keeps the ongoing APR apart from the intro period", () => {
    expect(runRules(ad({ ...card, body: "0% intro APR from January to June, then 19.99% to 28.99% variable APR after June. No annual fee." }))).toEqual([]);
  });
  it("asks only for the missing intro term in the fix", () => {
    const [finding] = runRules(ad({ ...card, body: "0% intro APR ending June 2028." })).filter((entry) => entry.ruleId === "card-intro-end");
    expect(finding.suggestedFix).toBe("Beside the first mention, say what the APR is afterwards.");
  });
  it("reports a repeated quote once", () => { expect(quotes("fee-claim", { body: "No fees. No fees." })).toEqual(["No fees"]); });
});

describe("findPercents", () => {
  const kinds = (text: string) => findPercents(text).map(({ value, kind, labelledApr }) => [value, kind, labelledApr]);
  it.each<[string, unknown[]]>([
    ["8.99% to 29.99% APR", [[8.99, "rate", true], [29.99, "rate", true]]],
    ["8.99 \u2013 29.99% APR", [[8.99, "rate", true], [29.99, "rate", true]]],
    ["between 8.99% and 29.99% APR", [[8.99, "rate", true], [29.99, "rate", true]]],
    ["The ongoing APR is 19.99% to 28.99% variable", [[19.99, "rate", true], [28.99, "rate", true]]],
    ["6.41% APR and 6.25% interest", [[6.41, "rate", true], [6.25, "rate", false]]],
    ["6.25% interest rate (APR 6.41%)", [[6.25, "rate", false], [6.41, "rate", true]]],
    ["0% APR plus 2% cash back", [[0, "rate", true], [2, "other", false]]],
    ["5 percent annual percentage rate", [[5, "rate", true]]],
    ["0% for 12 months", [[0, "rate", false]]],
    ["20% down, 0.25% autopay discount, 3% origination fee, 15% off", [[20, "other", false], [0.25, "other", false], [3, "other", false], [15, "other", false]]],
    ["a down payment of 5%", [[5, "other", false]]],
    ["cut your rate by 1%", [[1, "other", false]]],
    ["90% of applicants, 100% online", [[90, "other", false], [100, "other", false]]],
  ])("reads %s", (text, expected) => { expect(kinds(text)).toEqual(expected); });
  it("returns the exact words and position", () => {
    expect(findPercents("Now 8.99% APR.")).toEqual([{ value: 8.99, text: "8.99% APR", index: 4, kind: "rate", labelledApr: true }]);
  });
});

describe("matchRates", () => {
  it("links a rate only when all of its percentages are quoted as rates", () => {
    expect(matchRates("Rates from 8.99% to 29.99% APR", RATES)).toEqual(["loan_apr"]);
    expect(matchRates("Rates from 8.99% APR", RATES)).toEqual([]);
    expect(matchRates(CARD_OK, RATES)).toEqual(["card_apr", "card_intro"]);
    expect(matchRates("0% down and 0% foreign transaction fees", RATES)).toEqual([]);
  });
});
