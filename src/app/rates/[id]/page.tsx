import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Notice, PageHead, StatusBadge } from "@/components/ui";
import { can, currentStaff } from "@/lib/core/actors";
import { PRODUCT_LABEL } from "@/lib/core/format";
import type { Asset, Rate } from "@/lib/core/types";
import { listPartners } from "@/lib/partners";
import { getRate, rateImpact } from "@/lib/rates";
import { RateForm } from "./rate-form";

export const metadata: Metadata = { title: "Change a rate" };

/** Opens a finished email in the lead's own mail program. The private link stays out of it, because emails get forwarded. */
function emailLink(to: string, rate: Rate, ads: Asset[]): string {
  const body = [
    "Hello,", "", `Our ${rate.label} has changed. Please use this wording now: ${rate.display}`, "",
    `${ads.length === 1 ? "This live ad quotes" : "These live ads quote"} the old rate:`, ...ads.map((ad) => `- ${ad.title} (${ad.ref})`), "",
    "Please correct the live page, then send us the new version through your ClearPath link.", "", "ClearPath compliance",
  ].join("\r\n");
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent("Rate change: please update your ClearPath ads")}&body=${encodeURIComponent(body)}`;
}

function AdList({ title, note, ads }: { title: string; note: string; ads: Asset[] }) {
  if (ads.length === 0) return null;
  return (
    <section className="stack-tight">
      <h3>{title} ({ads.length})</h3>
      <p className="small muted">{note}</p>
      <ul className="stack-tight">
        {ads.map((ad) => (
          <li key={ad.id}>
            <Link href={`/assets/${ad.ref}`}>{ad.title}</Link> <StatusBadge status={ad.status} />
            <div className="small muted">{ad.ref}, {ad.partnerName ?? "ClearPath marketing"}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function RatePage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, me] = await Promise.all([params, currentStaff()]);
  const rate = await getRate(id);
  if (!rate) notFound();
  const { live, alreadyReopened, inReview, partners } = await rateImpact(id);
  const contacts = new Map((partners.length > 0 ? await listPartners() : []).map(({ name, contactEmail }) => [name, contactEmail]));
  const unused = live.length + alreadyReopened.length + inReview.length === 0;
  return (
    <>
      <PageHead title={rate.label}>{PRODUCT_LABEL[rate.product]}. Now {rate.display}.</PageHead>
      <div className="split">
        {can(me, "rate.edit")
          ? <RateForm key={rate.updatedAt.getTime()} rate={{ id: rate.id, percents: rate.percents, display: rate.display }} liveCount={live.length} />
          : <Notice>Only the compliance lead can change a rate. Switch person under Viewing as.</Notice>}
        <div className="panel stack" data-tour="rate-impact">
          <h2>Ads that quote this rate</h2>
          {unused && <p className="muted">No current ads quote it.</p>}
          <AdList title="Live" note="These go back to the top of the queue." ads={live} />
          <AdList title="Already in re-review" note="Their suggested fix changes to the new rate." ads={alreadyReopened} />
          <AdList title="Not approved yet" note="Ads in review are checked again now. The rest are checked when a new version arrives." ads={inReview} />
          {partners.length > 0 && (
            <section className="stack-tight">
              <h3>Partners to contact</h3>
              <p className="small muted">{alreadyReopened.some((ad) => ad.partnerName) ? "The email is written for you. It opens in your mail program, and you send it." : "After you change the rate, you can email each partner from here."}</p>
              <ul>{partners.map(({ name, count }) => {
                const outdated = alreadyReopened.filter((ad) => ad.partnerName === name);
                const to = contacts.get(name);
                return <li key={name}>{name}: {count} live {count === 1 ? "ad" : "ads"}{to && outdated.length > 0 && <>. <a href={emailLink(to, rate, outdated)}>Email {name}</a></>}</li>;
              })}</ul>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
