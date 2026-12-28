"use server";
import { cookies } from "next/headers";
import { currentStaff } from "@/lib/core/actors";
import { toResult } from "@/lib/core/errors";
import type { Result } from "@/lib/core/types";
import { encodeLayout, layoutCookie, layoutSchema } from "@/lib/metrics/layout";
import type { Layout } from "@/lib/metrics/sections";

const YEAR = 365 * 24 * 3600;

/** Keeps this person's dashboard setup in the browser. It changes no compliance record, so it is not in the audit trail. */
export async function saveLayoutAction(layout: Layout): Promise<Result> {
  return toResult(async () => {
    const value = encodeLayout(layoutSchema.parse(layout));
    (await cookies()).set(layoutCookie((await currentStaff()).id), value, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/dashboard", maxAge: YEAR });
    return undefined;
  });
}
