import Link from "next/link";
import { requireUser, getCurrentBrand } from "@/lib/auth";
import { query } from "@/lib/db";
import {
  LEAD_STATUSES,
  BUDGET_OPTIONS,
  TIMELINE_OPTIONS,
  formatDate,
  scoreLabel,
} from "@/lib/domain";
import { createLeadAction } from "@/app/actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Leads — ConvertLoop" };

export default async function LeadsPage({ searchParams }) {
  const user = await requireUser();
  const params = await searchParams;
  const { brand } = await getCurrentBrand(user);
  if (!brand) {
    return (
      <>
        <div className="page-head"><h1>Leads</h1></div>
        <div className="card">
          <p className="muted">Create a brand first.</p>
          <Link href="/brands" className="btn">Create a brand</Link>
        </div>
      </>
    );
  }

  const q = (params?.q || "").trim();
  const status = LEAD_STATUSES.includes(params?.status) ? params.status : "all";
  const minScore = Math.min(100, Math.max(0, Number(params?.min_score) || 0));

  const leads = await query(
    `SELECT id, name, email, phone, service, budget, timeline, score, status, source,
            (created_at AT TIME ZONE 'Asia/Dhaka')::date::text AS created_date
     FROM leads
     WHERE brand_id=$1
       AND ($2 = '' OR name ILIKE '%' || $2 || '%' OR email ILIKE '%' || $2 || '%'
            OR phone ILIKE '%' || $2 || '%' OR service ILIKE '%' || $2 || '%')
       AND ($3 = 'all' OR status = $3)
       AND score >= $4
     ORDER BY score DESC, created_at DESC`,
    [brand.id, q, status, minScore],
  );
  const services = await query(
    "SELECT name FROM services WHERE brand_id=$1 AND active=TRUE ORDER BY sort_order",
    [brand.id],
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Leads — {brand.name}</h1>
          <p className="muted" style={{ margin: 0 }}>
            Sorted by score, hottest first. Share the chat link to capture more:{" "}
            <Link href={`/chat/${brand.slug}`}>/chat/{brand.slug}</Link>
          </p>
        </div>
      </div>
      {params?.notice ? <div className="notice">{params.notice}</div> : null}
      {params?.error ? <div className="error-box">{params.error}</div> : null}

      <form className="toolbar" method="get">
        <div className="grow">
          <label htmlFor="q">Search leads</label>
          <input id="q" name="q" defaultValue={q} placeholder="Name, email, phone or service" />
        </div>
        <div>
          <label htmlFor="status">Status</label>
          <select id="status" name="status" defaultValue={status}>
            <option value="all">All statuses</option>
            {LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="min_score">Min score</label>
          <input
            id="min_score" name="min_score" type="number" min="0" max="100"
            defaultValue={minScore || ""} style={{ width: 90 }}
          />
        </div>
        <button className="btn secondary" type="submit">Filter</button>
        {q || status !== "all" || minScore ? (
          <Link href="/leads" className="btn secondary">Clear</Link>
        ) : null}
      </form>

      <div className="table-wrap" style={{ marginBottom: "1.5rem" }}>
        <table>
          <thead>
            <tr>
              <th>Lead</th>
              <th>Service</th>
              <th className="num">Score</th>
              <th>Status</th>
              <th>Captured</th>
            </tr>
          </thead>
          <tbody>
            {leads.length ? (
              leads.map((l) => (
                <tr key={l.id}>
                  <td>
                    <Link href={`/leads/${l.id}`}>{l.name || "Unnamed lead"}</Link>
                    <div className="muted small">
                      {[l.phone, l.email].filter(Boolean).join(" · ") || "no contact info"}
                    </div>
                  </td>
                  <td>
                    {l.service || "—"}
                    <div className="muted small">{[l.budget, l.timeline].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td className="num">
                    <span className="score-num">{l.score}</span>{" "}
                    <span className={`badge ${scoreLabel(l.score)}`}>{scoreLabel(l.score)}</span>
                  </td>
                  <td><span className={`badge ${l.status}`}>{l.status}</span></td>
                  <td>
                    {formatDate(l.created_date)}
                    <div className="muted small">via {l.source}</div>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={5} className="muted">
                  No leads match. New chat and booking leads will appear here automatically.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3>Add a lead manually</h3>
        <form action={createLeadAction}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="name">Name *</label>
              <input id="name" name="name" required />
            </div>
            <div className="field">
              <label htmlFor="service">Service</label>
              <select id="service" name="service">
                <option value="">—</option>
                {services.map((s) => (
                  <option key={s.name} value={s.name}>{s.name}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="phone">Phone / WhatsApp</label>
              <input id="phone" name="phone" placeholder="+8801XXXXXXXXX" />
            </div>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" name="email" type="email" />
            </div>
            <div className="field">
              <label htmlFor="budget">Budget</label>
              <select id="budget" name="budget">
                <option value="">—</option>
                {BUDGET_OPTIONS.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="timeline">Timeline</label>
              <select id="timeline" name="timeline">
                <option value="">—</option>
                {TIMELINE_OPTIONS.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="field">
            <label htmlFor="message">Message / notes from the lead</label>
            <textarea id="message" name="message" style={{ minHeight: 60 }} />
          </div>
          <button className="btn" type="submit">Add lead</button>
        </form>
      </div>
    </>
  );
}
