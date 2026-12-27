import Link from "next/link";
import { requireUser, getCurrentBrand } from "@/lib/auth";
import { query } from "@/lib/db";
import { TEMPLATE_VARIABLES, formatDate } from "@/lib/domain";
import { emailConfigured } from "@/lib/email";
import {
  updateRuleAction,
  createRuleAction,
  deleteRuleAction,
  runAutomationAction,
  retryQueuedAction,
} from "@/app/actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Automation — ConvertLoop" };

const STATUS_LABELS = {
  sent: "Email sent",
  queued: "Queued — email provider not configured",
  whatsapp_task: "WhatsApp task ready",
  failed: "Failed",
  cancelled: "Cancelled",
};

function offsetLabel(days) {
  if (days === 0) return "Instantly when a lead arrives";
  if (days === 1) return "1 day after lead arrives";
  return `${days} days after lead arrives`;
}

export default async function AutomationPage({ searchParams }) {
  const user = await requireUser();
  const params = await searchParams;
  const { brand } = await getCurrentBrand(user);
  if (!brand) {
    return (
      <>
        <div className="page-head"><h1>Automation</h1></div>
        <div className="card">
          <p className="muted">Create a brand first.</p>
          <Link href="/brands" className="btn">Create a brand</Link>
        </div>
      </>
    );
  }

  const [rules, reminders] = await Promise.all([
    query("SELECT * FROM rules WHERE brand_id=$1 ORDER BY sort_order, offset_days", [brand.id]),
    query(
      `SELECT r.id, r.channel, r.status, r.subject, r.recipient, r.wa_link, r.error,
              r.scheduled_for::text AS scheduled_for,
              l.id AS lead_id, l.name AS lead_name
       FROM reminders r JOIN leads l ON l.id = r.lead_id
       WHERE r.brand_id=$1
       ORDER BY r.created_at DESC, r.id DESC LIMIT 100`,
      [brand.id],
    ),
  ]);
  const queuedCount = reminders.filter((r) => r.status === "queued").length;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Automation — {brand.name}</h1>
          <p className="muted" style={{ margin: 0 }}>
            Follow-ups run instantly for new leads and daily at 09:00 (Dhaka).
            Each step fires once per lead — never twice, and never for booked
            or lost leads.
          </p>
        </div>
        <div className="actions-row" style={{ marginTop: 0 }}>
          <form action={runAutomationAction}>
            <button className="btn" type="submit">Run automation now</button>
          </form>
          <form action={retryQueuedAction}>
            <button className="btn secondary" type="submit">
              Retry queued emails{queuedCount ? ` (${queuedCount})` : ""}
            </button>
          </form>
        </div>
      </div>
      {params?.notice ? <div className="notice">{params.notice}</div> : null}
      {params?.error ? <div className="error-box">{params.error}</div> : null}
      {!emailConfigured() ? (
        <div className="notice">
          <strong>Email is not connected yet.</strong> Email follow-ups are
          safely queued in the Outbox below and are <em>not</em> sent until a
          Resend API key is added (see DEPLOY.md). WhatsApp tasks work right now.
        </div>
      ) : null}

      <h2 style={{ fontSize: "1.25rem", marginTop: "1.5rem" }}>Outbox &amp; follow-up history</h2>
      <div className="table-wrap" style={{ marginBottom: "2rem" }}>
        <table>
          <thead>
            <tr>
              <th>Lead</th>
              <th>Channel</th>
              <th>Status</th>
              <th>Scheduled</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {reminders.length ? (
              reminders.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link href={`/leads/${r.lead_id}`}>{r.lead_name || "Lead"}</Link>
                    <div className="muted small">{r.recipient || "no recipient"}</div>
                    {r.subject ? <div className="muted small">{r.subject}</div> : null}
                    {r.error ? <div className="small">{r.error}</div> : null}
                  </td>
                  <td>{r.channel === "whatsapp" ? "WhatsApp" : "Email"}</td>
                  <td>
                    <span className={`badge ${r.status === "sent" ? "sent-ok" : r.status}`}>
                      {STATUS_LABELS[r.status] || r.status}
                    </span>
                  </td>
                  <td>{formatDate(r.scheduled_for)}</td>
                  <td>
                    {r.wa_link && r.status === "whatsapp_task" ? (
                      <a className="btn small-btn" href={r.wa_link} target="_blank" rel="noreferrer">
                        Send on WhatsApp
                      </a>
                    ) : (
                      <span className="muted small">—</span>
                    )}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={5} className="muted">
                  No follow-ups yet. When a lead arrives, the instant response
                  will appear here.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <h2 style={{ fontSize: "1.25rem" }}>Follow-up sequence</h2>
      <p className="muted">
        Variables you can use:{" "}
        {TEMPLATE_VARIABLES.map((v) => (
          <code key={v} style={{ marginRight: "0.5rem" }}>{`{{${v}}}`}</code>
        ))}
      </p>

      {rules.map((rule) => (
        <div className="card" key={rule.id} style={{ marginBottom: "1rem" }}>
          <h3>
            {rule.name}{" "}
            <span className="badge">{offsetLabel(rule.offset_days)}</span>{" "}
            <span className="badge">{rule.channel}</span>{" "}
            {!rule.enabled ? <span className="badge lost">disabled</span> : null}
          </h3>
          <form action={updateRuleAction}>
            <input type="hidden" name="id" value={rule.id} />
            <div className="form-grid">
              <div className="field">
                <label htmlFor={`name-${rule.id}`}>Step name</label>
                <input id={`name-${rule.id}`} name="name" required defaultValue={rule.name} />
              </div>
              <div className="field">
                <label htmlFor={`offset-${rule.id}`}>Days after lead arrives (0 = instant)</label>
                <input
                  id={`offset-${rule.id}`} name="offset_days" type="number"
                  min="0" max="365" required defaultValue={rule.offset_days}
                />
              </div>
              <div className="field">
                <label htmlFor={`channel-${rule.id}`}>Channel</label>
                <select id={`channel-${rule.id}`} name="channel" defaultValue={rule.channel}>
                  <option value="email">Email (automatic)</option>
                  <option value="whatsapp">WhatsApp (ready-to-send task)</option>
                </select>
              </div>
              <div className="field checkbox-row" style={{ alignSelf: "end", paddingBottom: "0.6rem" }}>
                <input id={`enabled-${rule.id}`} name="enabled" type="checkbox" defaultChecked={rule.enabled} />
                <label htmlFor={`enabled-${rule.id}`}>Enabled</label>
              </div>
            </div>
            <div className="field">
              <label htmlFor={`subject-${rule.id}`}>Email subject</label>
              <input id={`subject-${rule.id}`} name="subject" defaultValue={rule.subject} />
            </div>
            <div className="field">
              <label htmlFor={`body-${rule.id}`}>Message</label>
              <textarea id={`body-${rule.id}`} name="body" required defaultValue={rule.body} />
            </div>
            <button className="btn secondary small-btn" type="submit">Save step</button>
          </form>
          <form action={deleteRuleAction} style={{ marginTop: "0.75rem" }}>
            <input type="hidden" name="id" value={rule.id} />
            <button className="btn danger small-btn" type="submit">Delete step</button>
          </form>
        </div>
      ))}

      <div className="card">
        <h3>Add a follow-up step</h3>
        <form action={createRuleAction}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="new-name">Step name</label>
              <input id="new-name" name="name" required placeholder="e.g. Day 14 check-in" />
            </div>
            <div className="field">
              <label htmlFor="new-offset">Days after lead arrives</label>
              <input id="new-offset" name="offset_days" type="number" min="0" max="365" required defaultValue={14} />
            </div>
            <div className="field">
              <label htmlFor="new-channel">Channel</label>
              <select id="new-channel" name="channel" defaultValue="email">
                <option value="email">Email (automatic)</option>
                <option value="whatsapp">WhatsApp (ready-to-send task)</option>
              </select>
            </div>
          </div>
          <div className="field">
            <label htmlFor="new-subject">Email subject</label>
            <input id="new-subject" name="subject" placeholder="Following up from {{brand_name}}" />
          </div>
          <div className="field">
            <label htmlFor="new-body">Message</label>
            <textarea
              id="new-body" name="body" required
              placeholder="Hi {{lead_name}}, following up about {{service}}. Book here: {{booking_link}}"
            />
          </div>
          <button className="btn" type="submit">Add step</button>
        </form>
      </div>
    </>
  );
}
