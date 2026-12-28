import { exportEvents, parseAuditQuery } from "@/lib/audit";
import { assertCan, currentStaff } from "@/lib/core/actors";
import { toResult } from "@/lib/core/errors";
import { torontoDay } from "@/lib/core/format";

/** The audit trail as CSV, with the same filters as the page. */
export async function GET(request: Request) {
  const query = Object.fromEntries(new URL(request.url).searchParams);
  const result = await toResult(async () => {
    assertCan(await currentStaff(), "audit.view");
    return exportEvents(parseAuditQuery(query));
  });
  if (!result.ok) return new Response(result.error, { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  // The byte order mark makes Excel read accents and quotation marks correctly.
  return new Response(`\ufeff${result.data}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="clearpath-audit-${torontoDay()}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
