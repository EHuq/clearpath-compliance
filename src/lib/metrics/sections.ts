/** The parts of the dashboard and how they are set up at first. Safe in the browser. */
import type { CustomMetric, TableView } from "./custom";

export const SECTIONS = { flow: "Where ads are", weekly: "Ads per week", speed: "Speed", metrics: "Your metrics", findings: "Most common findings", ads: "Ads behind the numbers" } as const;
export type SectionId = keyof typeof SECTIONS;
export const SECTION_IDS = Object.keys(SECTIONS) as [SectionId, ...SectionId[]];
export const MAX_METRICS = 12;

export interface Layout {
  /** The sections on show, in order. Any other section is hidden. */
  sections: SectionId[];
  metrics: CustomMetric[];
  table: TableView;
}

export const newMetric = (choices: Partial<CustomMetric> = {}): CustomMetric => ({
  id: "", name: "", measure: "ads", calculation: "median", scope: "submitted", group: "channel", order: "high", where: {}, limit: null, ...choices,
});
export const DEFAULT_LAYOUT: Layout = {
  sections: [...SECTION_IDS],
  metrics: [
    newMetric({ id: "open-by-reviewer", scope: "open", group: "reviewer" }),
    newMetric({ id: "approval-by-channel", measure: "hoursToApproval", scope: "approved" }),
    newMetric({ id: "findings-by-product", measure: "findings", calculation: "average", group: "product" }),
  ],
  table: { show: "open", columns: ["status", "reviewer", "launchDate", "waitingHours", "versions", "openFindings"], sort: "waitingHours", down: true },
};
/** Starting points for a new metric. */
export const EXAMPLES: [string, Partial<CustomMetric>][] = [
  ["Ads from each partner", { where: { source: "affiliate" }, group: "source" }],
  ["Approved first time by channel", { measure: "firstTime", scope: "approved", group: "channel" }],
  ["Longest wait by status", { measure: "waitingHours", calculation: "highest", scope: "open", group: "status" }],
  ["Ads that took 2 or more versions", { group: null, scope: "approved", limit: { of: "versions", is: "least", value: 2 } }],
];
