import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, getOwnedBrand } from "@/lib/auth";
import { query } from "@/lib/db";
import {
  LEAD_STATUSES,
  formatDate,
  formatTime,
  scoreLabel,
  whatsappLink,
} from "@/lib/domain";
import {
  updateLeadAction,
  deleteLeadAction,
  logCallAction,
  twilioCallAction,
} from "@/app/actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Lead — ConvertLoop" };

const REMINDER_LABELS = {
  sent: "Email sent",
  queued: "Queued in Outbox — email provider not configured",
  whatsapp_task: "WhatsApp task ready",
  failed: "Failed",
  cancelled: "Cancelled",
};

export default async function LeadDetailPage({ params, searchParams }) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;

  const [lead] = await query(
    `SELECT l.*, (l.created_at AT TIME ZONE 'Asia/Dhaka')::date::text AS created_date,
            b.name AS brand_name
     FROM leads l JOIN brands b ON b.id = l.brand_id
     WHERE l.id=$1 AND b.user_id=$2`,
    [Number(id), user.id],
  );
  if (!lead) notFound();
  const brand = await getOwnedBrand(user.id, lead.brand_id);

  const [reminders, appointments, callLogs] = await Promise.all([
    query(
      `SELECT r.id, r.channel, r.status, r.subject, r.wa_link, r.error,
              r.scheduled_for::text AS scheduled_for, ru.name AS rule_name
       FROM reminders r JOIN rules ru ON ru.id = r.rule_id
       WHERE r.lead_id=$1 ORDER BY r.created_at DESC`,
      [lead.id],
    ),
    query(
      `SELECT id, service, appt_date::text AS appt_date, appt_time, status
       FROM appointments WHERE lead_id=$1 ORDER BY appt_date DESC`,
      [lead.id],
    ),
    query(
      `SELECT id, kind, result, note, created_at::text AS created_at
       FROM call_logs WHERE lead_id=$1 ORDER BY created_at DESC`,
      [lead.id],
    ),
  ]);

  let breakdown = [];
  let conversation = [];
  try { breakdown = JSON.parse(lead.score_breakdown || "[]"); } catch {}
  try { conversation = JSON.parse(lead.conversation || "[]"); } catch {}
  const wa = lead.phone
    ? whatsappLink(lead.phone, `Hi ${lead.name}, this is ${lead.brand_name} following up on your enquiry about ${lead.service || "our services"}.`)
    : null;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>
            {lead.name || "Unnamed lead"}{" "}
            <span className={`badge ${scoreLabel(lead.score)}`}>score {lead.score}</span>{" "}
            <span className={`badge ${lead.status}`}>{lead.status}</span>
          </h1>
          <p className="muted" style={{ margin: 0 }}>
            {lead.brand_name} · {lead.service || "general enquiry"} · captured{" "}
            {formatDate(lead.created_date)} via {lead.source} ·{" "}
            <Link href="/leads">← All leads</Link>
          </p>
        </div>
        <div className="actions-row" style={{ marginTop: 0 }}>
          {lead.phone ? (
            <a className="btn" href={`tel:${lead.phone}`}>Call {lead.phone}</a>
          ) : null}
          {wa ? (
            <a className="btn secondary" href={wa} target="_blank" rel="noreferrer">
              WhatsApp
            </a>
          ) : null}
          {lead.email ? (
            <a className="btn secondary" href={`mailto:${lead.email}`}>Email</a>
          ) : null}
        </div>
      </div>
      {sp?.notice ? <div className="notice">{sp.notice}</div> : null}
      {sp?.error ? <div className="error-box">{sp.error}</div> : null}

      <div className="two-col">
        <div>
          <div className="card" style={{ marginBottom: "1rem" }}>
            <h3>Lead details</h3>
            <dl className="kv">
              <dt>Phone</dt><dd>{lead.phone || "—"}</dd>
              <dt>Email</dt><dd>{lead.email || "—"}</dd>
              <dt>Service</dt><dd>{lead.service || "—"}</dd>
              <dt>Budget</dt><dd>{lead.budget || "—"}</dd>
              <dt>Timeline</dt><dd>{lead.timeline || "—"}</dd>
              <dt>Message</dt><dd>{lead.message || "—"}</dd>
            </dl>
            <form action={updateLeadAction}>
              <input type="hidden" name="id" value={lead.id} />
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="status">Pipeline status</label>
                  <select id="status" name="status" defaultValue={lead.status}>
                    {LEAD_STATUSES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="assignee">Assignee</label>
                  <input id="assignee" name="assignee" defaultValue={lead.assignee} placeholder="Who owns this lead?" />
                </div>
              </div>
              <div className="field">
                <label htmlFor="notes">Internal notes</label>
                <textarea id="notes" name="notes" defaultValue={lead.notes} />
              </div>
              <button className="btn" type="submit">Save lead</button>
              <p className="muted small" style={{ marginTop: "0.6rem" }}>
                Marking a lead booked or lost cancels all pending follow-ups.
              </p>
            </form>
            <form action={deleteLeadAction} style={{ marginTop: "1rem" }}>
              <input type="hidden" name="id" value={lead.id} />
              <button className="btn danger small-btn" type="submit">Delete lead</button>
            </form>
          </div>

          <div className="card" style={{ marginBottom: "1rem" }}>
            <h3>Score breakdown — {lead.score}/100</h3>
            <ul className="activity-list">
              {breakdown.map((b, i) => (
                <li key={i}>
                  {b.label} <strong style={{ float: "right" }}>+{b.points}</strong>
                </li>
              ))}
            </ul>
          </div>

          <div className="card">
            <h3>Conversation</h3>
            {conversation.length ? (
              <div className="chat-log">
                {conversation.map((m, i) => (
                  <div
                    key={i}
                    className={`bubble ${m.from === "visitor" ? "visitor" : "bot"}`}
                    style={m.from === "visitor" ? { background: brand?.accent || "#b08d57" } : undefined}
                  >
                    {m.text}
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted" style={{ margin: 0 }}>
                No chat conversation stored for this lead (source: {lead.source}).
              </p>
            )}
          </div>
        </div>

        <div>
          <div className="card" style={{ marginBottom: "1rem" }}>
            <h3>Calling</h3>
            {lead.phone ? (
              <p>
                <a className="btn secondary small-btn" href={`tel:${lead.phone}`}>
                  Click to call {lead.phone}
                </a>
              </p>
            ) : (
              <p className="muted">This lead has no phone number.</p>
            )}
            {brand?.twilio_configured ? (
              <form action={twilioCallAction} style={{ marginBottom: "1rem" }}>
                <input type="hidden" name="id" value={lead.id} />
                <button className="btn small-btn" type="submit">
                  Call via Twilio bridge
                </button>
                <p className="muted small" style={{ marginTop: "0.5rem" }}>
                  Rings your agent number first, then connects the lead. Uses
                  your own Twilio account.
                </p>
              </form>
            ) : (
              <p className="muted small">
                Twilio bridge calling is not configured for this brand — add
                your own Twilio credentials in <Link href="/settings">Settings</Link> to
                enable it. AI voice calling is planned for phase 2.
              </p>
            )}
            <form action={logCallAction}>
              <input type="hidden" name="id" value={lead.id} />
              <div className="field">
                <label htmlFor="result">Call result</label>
                <input id="result" name="result" placeholder="e.g. Spoke — interested, call back Friday" />
              </div>
              <div className="field">
                <label htmlFor="note">Call note</label>
                <textarea id="note" name="note" style={{ minHeight: 60 }} />
              </div>
              <button className="btn secondary small-btn" type="submit">Log call</button>
            </form>
            {callLogs.length ? (
              <ul className="activity-list" style={{ marginTop: "1rem" }}>
                {callLogs.map((c) => (
                  <li key={c.id}>
                    <span className="badge">{c.kind}</span> {c.result}
                    {c.note ? <div className="small">{c.note}</div> : null}
                    <span className="when">
                      {new Date(c.created_at).toLocaleString("en-GB", { timeZone: "Asia/Dhaka" })}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <div className="card" style={{ marginBottom: "1rem" }}>
            <h3>Appointments</h3>
            {appointments.length ? (
              <ul className="activity-list">
                {appointments.map((a) => (
                  <li key={a.id}>
                    {a.service || "Appointment"} — {formatDate(a.appt_date)} at{" "}
                    {formatTime(a.appt_time)}{" "}
                    <span className={`badge ${a.status}`}>{a.status}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted" style={{ margin: 0 }}>No appointments for this lead yet.</p>
            )}
          </div>

          <div className="card">
            <h3>Follow-ups</h3>
            {reminders.length ? (
              <ul className="activity-list">
                {reminders.map((r) => (
                  <li key={r.id}>
                    <span className={`badge ${r.status === "sent" ? "sent-ok" : r.status}`}>
                      {REMINDER_LABELS[r.status] || r.status}
                    </span>{" "}
                    {r.rule_name} ({r.channel}) — {formatDate(r.scheduled_for)}
                    {r.error ? <span className="when">{r.error}</span> : null}
                    {r.wa_link && r.status === "whatsapp_task" ? (
                      <span className="when">
                        <a href={r.wa_link} target="_blank" rel="noreferrer">
                          Open WhatsApp with message ready →
                        </a>
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted" style={{ margin: 0 }}>
                No follow-ups yet. They are created automatically by the sequence.
              </p>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
