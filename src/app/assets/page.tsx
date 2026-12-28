import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Empty, PageHead, StatusBadge } from "@/components/ui";
import { CHANNEL_LABEL, formatDay, formatTime, PRODUCT_LABEL, STATUS_LABEL } from "@/lib/core/format";
import type { AssetStatus, Channel, Product } from "@/lib/core/types";
import { listPartners } from "@/lib/partners";
import { listAssets } from "@/lib/queue";

export const metadata: Metadata = { title: "All ads" };

const FILTERS = ["q", "status", "product", "channel", "partner"] as const;

export default async function AssetsPage({ searchParams }: PageProps<"/assets">) {
  const params = await searchParams;
  const value = (name: string) => { const given = params[name]; return (Array.isArray(given) ? given[0] : given) ?? ""; };
  const active = new URLSearchParams(FILTERS.flatMap((name) => (value(name) ? [[name, value(name)]] : [])));
  const [{ items, total, page, pages }, partners] = await Promise.all([
    listAssets({
      q: value("q"), status: value("status") as AssetStatus, product: value("product") as Product, channel: value("channel") as Channel,
      partnerId: value("partner") ? Number(value("partner")) : undefined, page: value("page") ? Number(value("page")) : undefined,
    }),
    listPartners(),
  ]);
  const pageLink = (target: number) => {
    const query = new URLSearchParams(active);
    if (target > 1) query.set("page", String(target));
    return `/assets?${query}`;
  };
  const select = (name: string, label: string, options: [string, string][]) => (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      <select id={name} name={name} className="input" defaultValue={options.some(([key]) => key === value(name)) ? value(name) : ""}>
        <option value="">Any</option>
        {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    </div>
  );
  return (
    <>
      <PageHead title="All ads">Every ad submitted, newest first.</PageHead>
      {/* The key refills the fields when the URL changes, for example after Clear. */}
      <Form action="/assets" key={active.toString()} className="panel stack" role="search" aria-label="Filter ads">
        <div className="field">
          <label htmlFor="q">Search</label>
          <input id="q" name="q" type="search" className="input" defaultValue={value("q")} placeholder="Title, submitter or CP-1001" />
        </div>
        <div className="grid-2">
          {select("status", "Status", Object.entries(STATUS_LABEL))}
          {select("product", "Product", Object.entries(PRODUCT_LABEL))}
          {select("channel", "Channel", Object.entries(CHANNEL_LABEL))}
          {partners.length > 0 && select("partner", "Partner", partners.map((partner) => [String(partner.id), partner.name]))}
        </div>
        <div className="row">
          <button type="submit" className="button button-primary">Filter</button>
          {active.size > 0 && <Link className="button" href="/assets">Clear</Link>}
        </div>
      </Form>
      {total === 0 ? (
        active.size > 0
          ? <Empty title="No ads match">Change the filters, or <Link href="/assets">clear them</Link>.</Empty>
          : <Empty title="No ads yet"><Link href="/submit">Submit the first one</Link></Empty>
      ) : (
        <>
          <p className="muted" role="status">{total} {total === 1 ? "ad" : "ads"}</p>
          <div className="table-wrap">
            <table>
              <thead><tr><th scope="col">Ref</th><th scope="col">Title</th><th scope="col">Status</th><th scope="col">Product</th><th scope="col">Channel</th><th scope="col">Submitted by</th><th scope="col">Submitted</th><th scope="col">Launch</th></tr></thead>
              <tbody>
                {items.map((ad) => (
                  <tr key={ad.id}>
                    <td className="mono" style={{ whiteSpace: "nowrap" }}>{ad.ref}</td>
                    <td style={{ minWidth: 180 }}><Link href={`/assets/${ad.ref}`}>{ad.title}</Link></td>
                    <td><StatusBadge status={ad.status} /></td>
                    <td>{PRODUCT_LABEL[ad.product]}</td>
                    <td>{CHANNEL_LABEL[ad.channel]}</td>
                    <td>{ad.submitterName}{ad.partnerId !== null && <span className="small muted"> (partner)</span>}</td>
                    <td style={{ whiteSpace: "nowrap" }}>{formatTime(ad.submittedAt)}</td>
                    <td style={{ whiteSpace: "nowrap" }}>{formatDay(ad.launchDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <nav className="row" aria-label="Pages">
              {page > 1 && <Link className="button button-small" href={pageLink(page - 1)}>Previous</Link>}
              <span>Page {page} of {pages}</span>
              {page < pages && <Link className="button button-small" href={pageLink(page + 1)}>Next</Link>}
            </nav>
          )}
        </>
      )}
    </>
  );
}
