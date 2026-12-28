import type { Metadata } from "next";
import Link from "next/link";
import { Empty, Notice, PageHead } from "@/components/ui";
import { can, currentStaff } from "@/lib/core/actors";
import { formatTime, PRODUCT_LABEL } from "@/lib/core/format";
import { getRates } from "@/lib/rates";

export const metadata: Metadata = { title: "Rates" };

export default async function RatesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [rates, me, query] = await Promise.all([getRates(), currentStaff(), searchParams]);
  const canEdit = can(me, "rate.edit");
  const changed = rates.find((rate) => rate.id === query.changed);
  const reopened = Number(query.reopened) || 0;
  return (
    <>
      <PageHead title="Rates">
        The rates ads may quote. Changing one sends every live ad that quotes it back for review.{!canEdit && " Only the compliance lead can change a rate."}
      </PageHead>
      {changed && (
        <Notice tone="good">
          {changed.label} is now {changed.display}.{" "}
          {reopened > 0 ? <>{reopened} live {reopened === 1 ? "ad needs" : "ads need"} re-review. <Link href="/">Open the queue</Link></> : "No live ads were affected."}
        </Notice>
      )}
      {rates.length === 0 ? <Empty title="No rates yet">Rates appear here once the sample data is loaded.</Empty> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th scope="col">Rate</th><th scope="col">Approved wording</th><th scope="col">Product</th><th scope="col">Last changed</th><th scope="col">Ads</th></tr></thead>
            <tbody>
              {rates.map((rate) => (
                <tr key={rate.id}>
                  <td className="label">{rate.label}</td>
                  <td>{rate.display}</td>
                  <td>{PRODUCT_LABEL[rate.product]}</td>
                  <td>{formatTime(rate.updatedAt)}<div className="small muted">{rate.updatedBy}</div></td>
                  <td><Link href={`/rates/${rate.id}`} aria-label={`${canEdit ? "Change" : "See ads for"} ${rate.label}`}>{canEdit ? "Change" : "See ads"}</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
