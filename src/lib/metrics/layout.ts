/**
 * How one person has set up their dashboard. Kept in a cookie for each demo person, not in the database:
 * the demo is public and has no passwords, so visitors would otherwise overwrite each other's setup.
 */
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { z } from "zod";
import { AppError } from "../core/errors";
import { ASSET_STATUSES, CHANNELS, PRODUCTS } from "../core/types";
import { CALCULATION_IDS, COLUMN_IDS, GROUP_IDS, LIMIT_MEASURES, MEASURE_IDS, SCOPE_IDS } from "./custom";
import { MAX_METRICS, SECTION_IDS, type Layout } from "./sections";

export const layoutCookie = (staffId: string) => `dashboard_${staffId}`;
/** Browsers drop a cookie over 4,096 bytes without saying so, and four people share one request header. */
const MAX_COOKIE = 3000;

export const whereSchema = z.object({
  status: z.enum(ASSET_STATUSES).optional().catch(undefined), product: z.enum(PRODUCTS).optional().catch(undefined), channel: z.enum(CHANNELS).optional().catch(undefined),
  source: z.string().min(1).max(120).optional().catch(undefined), reviewer: z.string().min(1).max(80).optional().catch(undefined),
});
const metricSchema = z.object({
  id: z.string().min(1).max(40), name: z.string().trim().max(60, "Keep the name under 60 characters."),
  measure: z.enum(MEASURE_IDS), calculation: z.enum(CALCULATION_IDS), scope: z.enum(SCOPE_IDS),
  group: z.enum(GROUP_IDS).nullable(), order: z.enum(["high", "low", "name"]), where: whereSchema,
  limit: z.object({ of: z.enum(LIMIT_MEASURES), is: z.enum(["least", "most"]), value: z.number().min(0).max(10_000) }).nullable(),
});
const unique = <T>(values: T[]) => [...new Set(values)];
export const layoutSchema = z.object({
  sections: z.array(z.enum(SECTION_IDS)).transform(unique),
  metrics: z.array(metricSchema).max(MAX_METRICS, `You can have up to ${MAX_METRICS} metrics. Remove one first.`),
  table: z.object({ show: z.enum(SCOPE_IDS), columns: z.array(z.enum(COLUMN_IDS)).transform(unique), sort: z.enum(["title", ...COLUMN_IDS]), down: z.boolean() }),
}) satisfies z.ZodType<Layout>;

/** Null when there is no saved setup, or it cannot be read. */
export function parseLayout(cookie: string | undefined): Layout | null {
  if (!cookie) return null;
  try {
    return layoutSchema.parse(JSON.parse(inflateRawSync(Buffer.from(cookie, "base64url"), { maxOutputLength: 100_000 }).toString()));
  } catch {
    return null;
  }
}
export function encodeLayout(layout: Layout): string {
  const text = deflateRawSync(JSON.stringify(layout)).toString("base64url");
  if (text.length > MAX_COOKIE) throw new AppError("invalid", "There is no room to save this. Remove a metric, or shorten some names.");
  return text;
}
