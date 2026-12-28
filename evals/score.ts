/** Compares found rule ids with expected ones. Owned by A3. */
export interface Score { caught: number; missed: string[]; falseAlarms: string[] }

/** Several findings under one rule count once. `inScope` limits what counts, such as fixed rules only. */
export function score(expected: string[], found: string[], inScope: (ruleId: string) => boolean = () => true): Score {
  const [want, got] = [new Set(expected.filter(inScope)), new Set(found.filter(inScope))];
  return { caught: [...want].filter((id) => got.has(id)).length, missed: [...want].filter((id) => !got.has(id)), falseAlarms: [...got].filter((id) => !want.has(id)) };
}

export function total(scores: Score[]): { caught: number; expected: number; missed: number; falseAlarms: number; adsWithFalseAlarms: number } {
  const sum = (count: (score: Score) => number) => scores.reduce((all, score) => all + count(score), 0);
  const [caught, missed] = [sum((score) => score.caught), sum((score) => score.missed.length)];
  return { caught, missed, expected: caught + missed, falseAlarms: sum((score) => score.falseAlarms.length), adsWithFalseAlarms: scores.filter((score) => score.falseAlarms.length).length };
}
