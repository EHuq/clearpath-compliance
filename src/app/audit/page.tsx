import type { Metadata } from "next";
import Link from "next/link";
import { Empty, Field, fieldProps, Notice, PageHead } from "@/components/ui";
import { describeEvent, EVENT_LABEL, listActors, listEvents, parseAuditQuery, type AuditQuery } from "@/lib/audit";
import { toResult } from "@/lib/core/errors";
import { formatTime } from "@/lib/core/format";

export const metadata: Metadata = { title: "Audit trail" };

const FILTERS = ["ad", "action", "person", "from", "to"] as const;

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const query: AuditQuery = {};
  for (const key of FILTERS) if (typeof params[key] === "string" && params[key]) query[key] = params[key];
  const before = Number(params.before);
  const cursor = Number.isSafeInteger(before) && before > 0 ? before : undefined;

  const [actors, result] = await Promise.all([listActors(), toResult(async () => listEvents(parseAuditQuery(query), cursor))]);
  const errors: Record<string, string> = result.ok ? {} : result.fields ?? {};
  const { events, next } = result.ok ? result.data : { events: [], next: null };
  const href = (path: string, extra: Record<string, string> = {}) => {
    const search = new URLSearchParams({ ...query, ...extra }).toString();
    return search ? `${path}?${search}` : path;
  };
  const filtered = Object.keys(query).length > 0;

  return (
    <>
      <PageHead title="Audit trail" actions={result.ok && events.length > 0 && <a className="button" data-tour="export" href={href("/api/export")}>Export {filtered ? "these results" : "all"} as CSV</a>}>
        Every action on every ad, with who did it and when. Records can&apos;t be edited or deleted.
      </PageHead>

      <form className="panel stack" data-tour="filters" action="/audit" key={href("")}>
        <div className="grid-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))" }}>
          <Field name="ad" label="Ad number" error={errors.ad}><input {...fieldProps("ad", errors.ad)} placeholder="CP-1001" defaultValue={query.ad} /></Field>
          <Field name="action" label="Action" error={errors.action}>
            <select {...fieldProps("action", errors.action)} defaultValue={query.action ?? ""}>
              <option value="">All actions</option>
              {Object.entries(EVENT_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </Field>
          <Field name="person" label="Person or partner">
            <select {...fieldProps("person")} defaultValue={query.person ?? ""}>
              <option value="">Everyone</option>
              {actors.map((name) => <option key={name}>{name}</option>)}
            </select>
          </Field>
          <Field name="from" label="From" error={errors.from}><input type="date" {...fieldProps("from", errors.from)} defaultValue={query.from} /></Field>
          <Field name="to" label="To" error={errors.to}><input type="date" {...fieldProps("to", errors.to)} defaultValue={query.to} /></Field>
        </div>
        <div className="row">
          <button className="button button-primary">Apply filters</button>
          {filtered && <Link className="button" href="/audit">Clear</Link>}
          <span className="small muted">Dates and times are in Toronto time.</span>
        </div>
      </form>

      {!result.ok ? <Notice tone="error">{result.error}</Notice> : events.length === 0 ? (
        <Empty title={filtered ? "Nothing matches these filters" : "Nothing recorded yet"}>{filtered ? "Try a wider date range or clear the filters." : "Actions appear here as soon as someone submits an ad."}</Empty>
      ) : (
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Events">
          <table>
            <thead><tr><th scope="col">Time</th><th scope="col">Ad</th><th scope="col">Person</th><th scope="col">What happened</th></tr></thead>
            <tbody>
              {events.map((event) => {
                const quote = typeof event.detail.quote === "string" ? event.detail.quote : "";
                return (
                  <tr key={event.id}>
                    <td style={{ whiteSpace: "nowrap" }}><time dateTime={event.createdAt.toISOString()} title={event.createdAt.toISOString()}>{formatTime(event.createdAt)}</time></td>
                    <td style={{ minWidth: 170 }}>{event.assetRef ? <><Link href={`/assets/${event.assetRef}`}>{event.assetRef}</Link><div className="small muted">{event.assetTitle}</div></> : <span className="muted">Not about one ad</span>}</td>
                    <td style={{ minWidth: 130 }}>{event.actorName}<div className="small muted">{event.actorRole}</div></td>
                    <td style={{ minWidth: 260 }}>{describeEvent(event)}{quote && <div className="small muted pre">“{quote}”</div>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {(cursor || next) && (
        <nav className="row" aria-label="Pages">
          {cursor && <Link className="button" href={href("/audit")}>Newest</Link>}
          {next && <Link className="button" href={href("/audit", { before: String(next) })}>Older</Link>}
        </nav>
      )}
    </>
  );
}
