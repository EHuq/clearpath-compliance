/** The side panels whose width a person can change, in pixels. */
export const PANELS = {
  menu: { label: "menu", min: 170, max: 340, start: 208, step: 16 },
  tour: { label: "feature tour", min: 260, max: 600, start: 312, step: 16 },
} as const;
export type PanelName = keyof typeof PANELS;

export function clampWidth(panel: PanelName, width: number): number {
  const { min, max } = PANELS[panel];
  return Math.round(Math.min(max, Math.max(min, width)));
}

/** The width saved in the panel's cookie, or the usual one when there is none or it makes no sense. */
export function savedWidth(panel: PanelName, cookie: string | undefined): number {
  const width = Number(cookie || NaN);
  return Number.isFinite(width) ? clampWidth(panel, width) : PANELS[panel].start;
}
