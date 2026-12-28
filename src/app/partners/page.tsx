import type { Metadata } from "next";
import { Empty, Notice, PageHead } from "@/components/ui";
import { can, currentStaff } from "@/lib/core/actors";
import { listPartners } from "@/lib/partners";
import { AddPartner, LinkControls } from "./controls";

export const metadata: Metadata = { title: "Partners" };

export default async function PartnersPage() {
  const [me, partners] = await Promise.all([currentStaff(), listPartners()]);
  const manages = can(me, "partner.manage");
  return (
    <>
      <PageHead title="Partners">Each affiliate submits ads through a private link, with no account. Anyone with the link can act as that partner.</PageHead>
      {!manages && <Notice>Only a lead can add partners or share links. To try the partner portal, switch to Ruth Adler under Viewing as.</Notice>}
      {partners.length === 0 ? <Empty title="No partners yet">{manages ? "Add the first one below." : "A lead can add the first one."}</Empty> : (
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Partners">
          <table>
            <thead>
              <tr>
                <th scope="col">Partner</th><th scope="col" className="num">Ads</th><th scope="col" className="num">Waiting for review</th>
                <th scope="col" className="num">Changes requested</th><th scope="col" className="num">Approved</th><th scope="col" className="num">Approved first time</th>
                {manages && <th scope="col">Private link</th>}
              </tr>
            </thead>
            <tbody>
              {partners.map((partner) => (
                <tr key={partner.id} data-tour={`partner-${partner.id}`}>
                  <td><strong>{partner.name}</strong>{!partner.active && " (inactive)"}<div className="small muted">{partner.contactEmail}</div></td>
                  <td className="num">{partner.total}</td><td className="num">{partner.waiting}</td><td className="num">{partner.changesRequested}</td><td className="num">{partner.approved}</td>
                  <td className="num">{partner.firstPassRate === null ? "None decided" : `${Math.round(partner.firstPassRate * 100)}%`}</td>
                  {manages && <td><LinkControls id={partner.id} name={partner.name} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="small muted">Approved first time is the share of decided ads that were approved on version 1.</p>
      {manages && <AddPartner />}
    </>
  );
}
