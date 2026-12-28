/** The most boxes in one row. More than this is hard to count at a glance, and the number is written beside them. */
export const MOST_BLOCKS = 8;

/** The boxes to draw for `items`, at most `max`. When some are left out, the last box stands for the rest. */
export function capBlocks<T>(items: T[], max: number = MOST_BLOCKS): { shown: T[]; more: boolean } {
  return { shown: items.slice(0, max), more: items.length > max };
}
