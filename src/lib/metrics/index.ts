/** Dashboard numbers, all worked out from `events`. Owned by E2. */
export interface Metrics {
  decided: number;                     // ads first approved in the period
  medianHoursToApproval: number | null; // first submission to first approval
  medianHoursWaiting: number | null;    // the part of that time spent waiting on compliance, not the submitter
  medianRounds: number | null;          // versions needed for first approval
  firstPassRate: number | null;         // share approved on version 1
  backlog: { status: string; count: number; oldestDays: number }[]; // now, not the period
  weekly: { weekStart: string; submitted: number; approved: number }[]; // Mondays, empty weeks as 0
  topRules: { ruleId: string; count: number; dismissedRate: number }[]; // top 5; a high dismissed rate marks a noisy rule
}
/** `days` is 30 or 90. A median of no values is null and shows as "Not enough data", never 0. */
export async function getMetrics(_days: 30 | 90): Promise<Metrics> {
  return { decided: 0, medianHoursToApproval: null, medianHoursWaiting: null, medianRounds: null, firstPassRate: null, backlog: [], weekly: [], topRules: [] };
}

/** Pure: adds up the time an ad spent in in_review, from its ordered events. Tested directly. */
export function hoursWaitingOnCompliance(events: { type: string; createdAt: Date }[]): number { throw new Error("E2"); }
