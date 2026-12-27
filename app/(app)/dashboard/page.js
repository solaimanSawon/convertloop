import Link from "next/link";
import { requireUser, getCurrentBrand } from "@/lib/auth";
import { query } from "@/lib/db";
import {
  LEAD_STATUSES,
  dhakaToday,
  addDays,
  formatDate,
  formatTime,
  scoreLabel,
} from "@/lib/domain";
import { countReadyFollowUps, chatLink, bookingLink } from "@/lib/automation";
import { emailConfigured } from "@/lib/email";
import { runAutomationAction } from "@/app/actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboard — ConvertLoop" };

export default async function DashboardPage({ searchParams }) {
  const user = await requireUser();
  const params = await searchParams;
  const { brand } = await getCurrentBrand(user);

  if (!brand) {
    return (
      <>
        <div className="page-head"><h1>Dashboard</h1></div>
        <div className="card">
          <h3>Create your first brand</h3>
          <p className="muted">
            A brand is one business you manage — it gets its own chat widget,
            booking page, leads and follow-ups.
          </p>
          <Link href="/brands" className="btn">Create a brand</Link>
        </div>
      </>
    );
  }

  const today = dhakaToday();
  const weekAgo = addDays(today, -7);

  const [totals, pipeline, upcoming, recentLeads, queue, activity, readyCount] =
    await Promise.all([
      query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE (created_at AT TIME ZONE 'Asia/Dhaka')::date >= $2::date)::int AS this_week,
                COUNT(*) FILTER (WHERE status='qualified')::int AS qualified,
                COUNT(*) FILTER (WHERE status='booked')::int AS booked
         FROM leads WHERE brand_id=$1`,
        [brand.id, weekAgo],
      ),
      query(
        "SELECT status, COUNT(*)::int AS n FROM leads WHERE brand_id=$1 GROUP BY status",
        [brand.id],
      ),
      query(
        `SELECT id, name, service, appt_date::text AS appt_date, appt_time, status, lead_id
         FROM appointments
         WHERE brand_id=$1 AND status IN ('booked','confirmed') AND appt_date >= $2::date
         ORDER BY appt_date, appt_time LIMIT 8`,
        [brand.id, today],
      ),
      query(
        `SELECT id, name, service, score, status, source,
                (created_at AT TIME ZONE 'Asia/Dhaka')::date::text AS created_date
         FROM leads WHERE brand_id=$1 ORDER BY created_at DESC LIMIT 8`,
        [brand.id],
      ),
      query(
        "SELECT status, COUNT(*)::int AS n FROM reminders WHERE brand_id=$1 GROUP BY status",
        [brand.id],
      ),
      query(
        `SELECT id, message, created_at::text AS created_at FROM activity
         WHERE brand_id=$1 ORDER BY created_at DESC, id DESC LIMIT 10`,
        [brand.id],
      ),
      countReadyFollowUps(brand.id, today),
    ]);

  const t = totals[0];
  const conversion = t.total ? Math.round((t.booked / t.total) * 100) : 0;
  const pipelineMap = Object.fromEntries(pipeline.map((r) => [r.status, r.n]));
  const queueMap = Object.fromEntries(queue.map((r) => [r.status, r.n]));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{brand.name}</h1>
          <div className="head-links">
            <Link href={`/chat/${brand.slug}`}><strong>Chat</strong> {chatLink(brand.slug)}</Link>
            <Link href={`/book/${brand.slug}`}><strong>Booking</strong> {bookingLink(brand.slug)}</Link>
          </div>
        </div>
        <form action={runAutomationAction}>
          <button className="btn" type="submit">Run automation now</button>
        </form>
      </div>

      {params?.notice ? <div className="notice">{params.notice}</div> : null}
      {params?.error ? <div className="error-box">{params.error}</div> : null}
      {!emailConfigured() ? (
        <div className="notice">
          Email provider is not configured yet, so email follow-ups wait in the
          Outbox (Automation page) instead of sending. WhatsApp tasks still
          work. See DEPLOY.md to connect Resend.
        </div>
      ) : null}

      <div className="stats">
        <div className="card stat">
          <div className="label">Leads this week</div>
          <div className="value">{t.this_week}</div>
          <div className="hint">{t.total} total leads</div>
        </div>
        <div className="card stat">
          <div className="label">Qualified</div>
          <div className="value">{t.qualified}</div>
          <div className="hint">ready for a sales conversation</div>
        </div>
        <div className="card stat">
          <div className="label">Upcoming appointments</div>
          <div className="value">{upcoming.length}</div>
          <div className="hint">
            {upcoming.length
              ? `next: ${formatDate(upcoming[0].appt_date)} ${formatTime(upcoming[0].appt_time)}`
              : "none booked yet"}
          </div>
        </div>
        <div className="card stat">
          <div className="label">Conversion</div>
          <div className="value">{conversion}%</div>
          <div className="hint">{t.booked} booked of {t.total} leads</div>
        </div>
      </div>

      <div className="pipeline">
        {LEAD_STATUSES.map((s) => (
          <div className={`card stage-${s}`} key={s}>
            <div className="count">{pipelineMap[s] || 0}</div>
            <div className="label">{s}</div>
          </div>
        ))}
      </div>

      <div className="two-col">
        <div className="card">
          <h3>Recent leads</h3>
          {recentLeads.length ? (
            <ul className="activity-list">
              {recentLeads.map((l) => (
                <li key={l.id}>
                  <Link href={`/leads/${l.id}`}>{l.name || "Unnamed lead"}</Link>
                  {" — "}{l.service || "general enquiry"}{" "}
                  <span className={`badge ${scoreLabel(l.score)}`}>score {l.score}</span>{" "}
                  <span className={`badge ${l.status}`}>{l.status}</span>
                  <span className="when">{formatDate(l.created_date)} · via {l.source}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="empty-state">
              <div className="empty-title">No leads yet</div>
              <p>
                Share your chat link and new leads will land here automatically:{" "}
                <Link href={`/chat/${brand.slug}`}>{chatLink(brand.slug)}</Link>
              </p>
            </div>
          )}
          <div className="actions-row">
            <Link href="/leads" className="btn secondary small-btn">Open leads</Link>
            <Link href="/settings" className="btn secondary small-btn">Widget embed code</Link>
          </div>
        </div>

        <div>
          <div className="card" style={{ marginBottom: "1rem" }}>
            <h3>Automation queue</h3>
            <p className="muted">
              {readyCount > 0
                ? `${readyCount} follow-up(s) ready to go out on the next run.`
                : "No follow-ups waiting — everything due has been handled."}
            </p>
            <ul className="activity-list">
              <li>Queued in Outbox: <strong>{queueMap.queued || 0}</strong></li>
              <li>WhatsApp tasks waiting: <strong>{queueMap.whatsapp_task || 0}</strong></li>
              <li>Emails sent: <strong>{queueMap.sent || 0}</strong></li>
              <li>Failed: <strong>{queueMap.failed || 0}</strong></li>
            </ul>
            <div className="actions-row">
              <Link href="/automation" className="btn secondary small-btn">Open automation</Link>
            </div>
          </div>

          <div className="card">
            <h3>Upcoming appointments</h3>
            {upcoming.length ? (
              <ul className="activity-list">
                {upcoming.map((a) => (
                  <li key={a.id}>
                    {a.lead_id ? <Link href={`/leads/${a.lead_id}`}>{a.name}</Link> : a.name}
                    {" — "}{a.service || "appointment"}
                    <span className="when">
                      {formatDate(a.appt_date)} at {formatTime(a.appt_time)} · {a.status}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="empty-state">
                <div className="empty-title">No upcoming appointments</div>
                <p>When a visitor books from your booking page, it will show up here.</p>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: "1rem" }}>
        <h3>Recent activity</h3>
        {activity.length ? (
          <ul className="activity-list">
            {activity.map((a) => (
              <li key={a.id}>
                {a.message}
                <span className="when">
                  {new Date(a.created_at).toLocaleString("en-GB", { timeZone: "Asia/Dhaka" })}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="empty-state">
            <div className="empty-title">Nothing yet</div>
            <p>Lead, booking and follow-up activity will appear here as it happens.</p>
          </div>
        )}
      </div>
    </>
  );
}
