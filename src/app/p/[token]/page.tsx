import type { Metadata } from "next";
import Link from "next/link";
import { Empty, PageHead, StatusBadge } from "@/components/ui";
import { formatDay, PRODUCT_LABEL } from "@/lib/core/format";
import { partnerAssets } from "@/lib/partners";
import { requirePartner } from "./partner";

export const metadata: Metadata = { title: "Your ads" };

export default async function PartnerPortalPage({ params }: { params: Promise<{ token: string }> }) {
  const partner = await requirePartner((await params).token);
  const ads = await partnerAssets(partner.id);
  const home = `/p/${partner.token}`;
  const waiting = ads.filter((ad) => ad.status === "changes_requested").length;
  const submit = <Link className="button button-primary" href={`${home}/submit`}>Submit an ad</Link>;
  return (
    <>
      <PageHead title="Your ads" actions={submit}>
        {partner.name}. {waiting > 0 ? `${waiting} ${waiting === 1 ? "ad needs" : "ads need"} changes from you.` : "Nothing needs changes from you."}
      </PageHead>
      {ads.length === 0 ? (
        <Empty title="No ads yet">Submit your first ad. ClearPath must approve it before you publish.</Empty>
      ) : (
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Your ads">
          <table>
            <thead><tr><th scope="col">Ad</th><th scope="col">Status</th><th scope="col">Product</th><th scope="col">Launch date</th></tr></thead>
            <tbody>
              {ads.map((ad) => (
                <tr key={ad.id} data-tour={`ad-${ad.ref}`}>
                  <td><Link href={`${home}/ads/${ad.ref}`}>{ad.title}</Link><div className="small muted">{ad.ref}</div></td>
                  <td><StatusBadge status={ad.status} /></td>
                  <td>{PRODUCT_LABEL[ad.product]}</td>
                  <td>{formatDay(ad.launchDate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
