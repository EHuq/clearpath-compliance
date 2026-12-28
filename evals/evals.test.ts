import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rulesFor } from "../src/lib/core/catalogue";
import { EVAL_ADS } from "./ads";
import { score, total } from "./score";

describe("evaluation set", () => {
  it("has at least 24 ads, 6 of them clean, with unique names", () => {
    expect(EVAL_ADS.length).toBeGreaterThanOrEqual(24);
    expect(EVAL_ADS.filter((ad) => ad.expected.length === 0).length).toBeGreaterThanOrEqual(6);
    expect(new Set(EVAL_ADS.map((ad) => ad.name)).size).toBe(EVAL_ADS.length);
  });
  it.each(EVAL_ADS)("$name uses rules that apply to it", ({ ad, expected, image }) => {
    const allowed = rulesFor({ source: "internal", ...ad }).map((rule) => rule.id);
    for (const id of expected) expect(allowed).toContain(id);
    if (image) expect(existsSync(`evals/images/${image}`)).toBe(true);
  });
});

describe("score", () => {
  it("counts each rule once, within scope", () => {
    const result = score(["a", "b", "ai"], ["a", "a", "c"], (id) => id !== "ai");
    expect(result).toEqual({ caught: 1, missed: ["b"], falseAlarms: ["c"] });
    expect(total([result, score([], [])])).toEqual({ caught: 1, expected: 2, missed: 1, falseAlarms: 1, adsWithFalseAlarms: 1 });
  });
});
