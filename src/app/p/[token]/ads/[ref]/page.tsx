import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Facts, Notice, PageHead, StatusBadge } from "@/components/ui";
import { getAsset, parseRef } from "@/lib/core/assets";
import { formatDay, formatTime, PRODUCT_LABEL } from "@/lib/core/format";
import { partnerFeedback, rateNotices } from "@/lib/partners";
import { AdForm } from "../../ad-form";
import { NEXT_STEP, requirePartner } from "../../partner";
import { Withdraw } from "./withdraw";

export const metadata: Metadata = { title: "Your ad" };

export default async function PartnerAdPage({ params, searchParams }: { params: Promise<{ token: string; ref: string }>; searchParams: Promise<{ sent?: string }> }) {
  const { token, ref } = await params;
  const partner = await requirePartner(token);
  const id = parseRef(ref);
  // Findings stay out of this page. Only partnerFeedback decides what a partner may see.
  const detail = id ? await getAsset(id, { partnerId: partner.id }) : null;
  if (!detail) notFound();
  const { asset, versions } = detail;
  const latest = versions[0];
  const feedback = asset.status === "changes_requested" ? await partnerFeedback(asset.id, partner.id) : null;
  const changedRates = asset.status === "needs_rereview" ? await rateNotices(asset.id, partner.id) : [];
  const canRevise = asset.status === "changes_requested" || asset.status === "needs_rereview";
  const justSent = (await searchParams).sent === "1" && asset.status === "in_review";

  return (
    <>
      <Link href={`/p/${token}`}>Back to your ads</Link>
      <PageHead title={asset.title} />
      <Facts items={[["Ad number", asset.ref, "whole"], ["Product", PRODUCT_LABEL[asset.product]], ["Launch", formatDay(asset.launchDate), "whole"]]} />
      {justSent && <Notice tone="good">Version {latest.number} was sent for review.</Notice>}
      <div className="row"><StatusBadge status={asset.status} /><span>{NEXT_STEP[asset.status]}</span></div>

      {latest.byReviewer && asset.status === "approved" && <Notice>ClearPath edited your ad before approving it. Use the wording in version {latest.number}, below.</Notice>}
      {latest.byReviewer && (asset.status === "in_review" || asset.status === "needs_rereview") && <Notice>ClearPath is editing your ad. Version {latest.number} isn&apos;t approved yet, so please wait before you use it.</Notice>}

      {!latest.byReviewer && changedRates.length > 0 && (
        <section className="stack" aria-labelledby="rates">
          <h2 id="rates">What to change</h2>
          {changedRates.map((rate) => (
            <article className="finding" key={rate.label}>
              <h3>{rate.label}</h3>
              <p><span className="label">Old:</span> {rate.from}</p>
              <p><span className="label">Use now:</span> {rate.to}</p>
            </article>
          ))}
        </section>
      )}

      {feedback && (
        <section className="stack" aria-labelledby="feedback">
          <h2 id="feedback">What to change</h2>
          {feedback.note && <div className="panel"><p className="label">Note from ClearPath</p><p className="pre">{feedback.note}</p></div>}
          {feedback.items.map((item, index) => (
            <article className="finding" key={index}>
              <h3>{item.rule}</h3>
              {item.quote && <blockquote><mark>{item.quote}</mark></blockquote>}
              <p>{item.explanation}</p>
              <p><span className="label">Fix:</span> {item.fix}</p>
            </article>
          ))}
        </section>
      )}

      {canRevise && (
        <section className="stack" aria-labelledby="revise" data-tour="revise">
          <h2 id="revise">Send version {latest.number + 1}</h2>
          <AdForm key={latest.id} token={token} revising={{ ref: asset.ref, versionId: latest.id, body: latest.body, disclosures: latest.disclosures, hasImage: latest.hasImage }} />
        </section>
      )}

      <section className="stack" aria-labelledby="versions">
        <h2 id="versions">Versions</h2>
        {versions.map((version) => (
          <details className="panel" key={version.id} open={version.id === latest.id && !canRevise}>
            <summary>Version {version.number}, {version.byReviewer ? "edited by ClearPath, " : version.createdBy === partner.name ? "sent " : "sent by ClearPath "}{formatTime(version.createdAt)}</summary>
            <div className="stack" style={{ marginTop: 12 }}>
              {version.changeNote && <p><span className="label">{version.number === 1 ? "Note for the reviewer:" : "What changed:"}</span> {version.changeNote}</p>}
              <div><p className="label">Ad copy</p><p className="pre">{version.body}</p></div>
              {version.disclosures && <div><p className="label">Disclosures</p><p className="pre">{version.disclosures}</p></div>}
              {version.hasImage && (
                <img src={`/api/images/${version.id}?t=${token}`} alt={`Image for version ${version.number}`} style={{ maxWidth: "100%", maxHeight: 420, justifySelf: "start" }} loading="lazy" />
              )}
            </div>
          </details>
        ))}
      </section>
      {asset.status !== "withdrawn" && <Withdraw token={token} adRef={asset.ref} />}
    </>
  );
}
