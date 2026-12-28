/**
 * `npm run eval` measures the checks against the labelled ads in evals/ads.ts. Owned by A3.
 * The AI part needs GEMINI_API_KEY and a set-up database. Its results are cached, so a second run is free.
 */
import { readFile } from "node:fs/promises";
import { runAiCheck } from "../src/lib/checks/ai";
import { runRules } from "../src/lib/checks/rules";
import { getRule } from "../src/lib/core/catalogue";
import { closeDb } from "../src/lib/core/db";
import type { CheckInput } from "../src/lib/core/types";
import { EVAL_ADS, RATES, type EvalAd } from "../evals/ads";
import { score, total, type Score } from "../evals/score";

/** Time between the starts of two AI calls, to stay below the free tier's calls per minute. */
const SPACING_MS = 4_000;
const isFixed = (ruleId: string) => getRule(ruleId).kind === "fixed";

async function toInput({ ad, image }: EvalAd): Promise<CheckInput> {
  return {
    source: "internal", disclosures: "", ...ad, rates: RATES.filter((rate) => rate.product === ad.product),
    ...(image && { image: { type: "image/png", data: await readFile(new URL(`../evals/images/${image}`, import.meta.url)) } }),
  };
}

function report(title: string, results: { name: string; score: Score }[]): void {
  const sum = total(results.map((result) => result.score));
  console.log(`\n${title}`);
  console.log(`  Caught ${sum.caught} of ${sum.expected}. Missed ${sum.missed}. False alarms: ${sum.falseAlarms}, on ${sum.adsWithFalseAlarms} of ${results.length} ads.`);
  for (const { name, score: { missed, falseAlarms } } of results) {
    if (missed.length) console.log(`  missed       ${name}: ${missed.join(", ")}`);
    if (falseAlarms.length) console.log(`  false alarm  ${name}: ${falseAlarms.join(", ")}`);
  }
}

async function main(): Promise<void> {
  const ads = await Promise.all(EVAL_ADS.map(async (entry) => ({ ...entry, input: await toInput(entry) })));
  const withRules = ads.map((entry) => ({ ...entry, found: runRules(entry.input).map((finding) => finding.ruleId) }));
  console.log(`${ads.length} invented ads, ${ads.filter((entry) => entry.expected.length === 0).length} of them with no problems.`);
  report("Fixed rules alone, on the fixed rules", withRules.map(({ name, expected, found }) => ({ name, score: score(expected, found, isFixed) })));
  report("Fixed rules alone, on every rule", withRules.map(({ name, expected, found }) => ({ name, score: score(expected, found) })));

  if (!process.env.GEMINI_API_KEY) return console.log("\nWith AI: not run. Set GEMINI_API_KEY to include it.");
  const results: { name: string; score: Score }[] = [];
  const unchecked: string[] = [];
  await Promise.all(withRules.map(async ({ name, expected, input, found }, position) => {
    await new Promise((resolve) => setTimeout(resolve, position * SPACING_MS));
    const ai = await runAiCheck(input);
    if (ai.status === "failed") unchecked.push(`${name}: ${ai.note}`);
    else results.push({ name, score: score(expected, [...found, ...ai.findings.map((finding) => finding.ruleId)]) });
  }));
  report("Fixed rules with AI, on every rule", results);
  if (unchecked.length) console.log(`\nLeft out because the AI check failed on ${unchecked.length} ads:\n  ${unchecked.join("\n  ")}`);
}

main().finally(closeDb).catch((error) => { console.error(error); process.exitCode = 1; });
