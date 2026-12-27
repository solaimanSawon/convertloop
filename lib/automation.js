import { query, logActivity } from "./db.js";
import {
  dhakaToday,
  renderTemplate,
  followUpDecision,
  whatsappLink,
} from "./domain.js";
import { sendEmail } from "./email.js";

export function appBaseUrl() {
  return (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, "");
}

export function bookingLink(slug) {
  return `${appBaseUrl()}/book/${slug}`;
}

export function chatLink(slug) {
  return `${appBaseUrl()}/chat/${slug}`;
}

/**
 * Run the follow-up engine for one brand.
 * Idempotent: reminders has UNIQUE(lead_id, rule_id) + ON CONFLICT DO NOTHING,
 * so running twice creates no duplicates. Booked/lost leads never get new
 * follow-ups. Email only sends when Resend is configured; otherwise the
 * reminder waits in the Outbox with an honest queued status.
 */
export async function runAutomationForBrand(brandId, today = dhakaToday()) {
  const [brand] = await query(
    "SELECT id, user_id, name, slug FROM brands WHERE id = $1",
    [brandId],
  );
  if (!brand) return { created: 0, sent: 0, queued: 0, whatsapp: 0, failed: 0 };

  const rules = await query(
    "SELECT * FROM rules WHERE brand_id = $1 AND enabled = TRUE ORDER BY sort_order, offset_days",
    [brandId],
  );
  const leads = await query(
    `SELECT id, name, email, phone, service, status,
            (created_at AT TIME ZONE 'Asia/Dhaka')::date::text AS created_date
     FROM leads
     WHERE brand_id = $1 AND status NOT IN ('booked','lost')`,
    [brandId],
  );

  const result = { created: 0, sent: 0, queued: 0, whatsapp: 0, failed: 0 };

  for (const lead of leads) {
    for (const rule of rules) {
      const decision = followUpDecision({
        lead,
        rule,
        today,
        alreadyExists: false, // unique constraint below is the real guard
      });
      if (!decision.create) continue;

      const vars = {
        lead_name: lead.name || "there",
        brand_name: brand.name,
        service: lead.service || "your enquiry",
        booking_link: bookingLink(brand.slug),
      };
      const subject = renderTemplate(rule.subject, vars);
      const body = renderTemplate(rule.body, vars);
      const recipient = rule.channel === "email" ? lead.email : lead.phone;

      const inserted = await query(
        `INSERT INTO reminders (brand_id, lead_id, rule_id, channel, status, subject, body, recipient, scheduled_for)
         VALUES ($1,$2,$3,$4,'queued',$5,$6,$7,$8)
         ON CONFLICT (lead_id, rule_id) DO NOTHING
         RETURNING id`,
        [brandId, lead.id, rule.id, rule.channel, subject, body, recipient || "", decision.scheduledFor],
      );
      if (!inserted.length) continue;
      const reminderId = inserted[0].id;
      result.created += 1;

      if (rule.channel === "whatsapp") {
        const link = whatsappLink(lead.phone, body);
        if (link) {
          await query(
            "UPDATE reminders SET status='whatsapp_task', wa_link=$1 WHERE id=$2",
            [link, reminderId],
          );
          result.whatsapp += 1;
          await logActivity(
            brand.user_id, brandId, "whatsapp_task",
            `WhatsApp follow-up ready for ${lead.name || "lead"} (${brand.name}) — tap to send.`,
            lead.id,
          );
        } else {
          await query(
            "UPDATE reminders SET status='failed', error=$1 WHERE id=$2",
            ["Lead has no usable WhatsApp number", reminderId],
          );
          result.failed += 1;
        }
      } else if (!lead.email) {
        await query(
          "UPDATE reminders SET status='failed', error=$1 WHERE id=$2",
          ["Lead has no email address", reminderId],
        );
        result.failed += 1;
      } else {
        const sent = await sendEmail({ to: lead.email, subject, body });
        if (sent.status === "sent") {
          await query(
            "UPDATE reminders SET status='sent', sent_at=now(), error=NULL WHERE id=$1",
            [reminderId],
          );
          result.sent += 1;
          await logActivity(
            brand.user_id, brandId, "followup_sent",
            `Follow-up email sent to ${lead.name || lead.email} (${brand.name}).`,
            lead.id,
          );
        } else if (sent.status === "queued") {
          await query("UPDATE reminders SET status='queued', error=$1 WHERE id=$2", [
            sent.error, reminderId,
          ]);
          result.queued += 1;
          await logActivity(
            brand.user_id, brandId, "followup_queued",
            `Follow-up for ${lead.name || lead.email} queued in Outbox — email provider not configured.`,
            lead.id,
          );
        } else {
          await query("UPDATE reminders SET status='failed', error=$1 WHERE id=$2", [
            sent.error, reminderId,
          ]);
          result.failed += 1;
        }
      }
    }
  }
  return result;
}

export async function runAutomationForAll(today = dhakaToday()) {
  const brands = await query("SELECT id FROM brands ORDER BY id");
  const totals = { brands: brands.length, created: 0, sent: 0, queued: 0, whatsapp: 0, failed: 0 };
  for (const b of brands) {
    const r = await runAutomationForBrand(b.id, today);
    for (const k of ["created", "sent", "queued", "whatsapp", "failed"]) totals[k] += r[k];
  }
  return totals;
}

export async function retryQueuedEmails(brandId) {
  const queued = await query(
    `SELECT r.id, r.subject, r.body, r.recipient, r.lead_id, l.name AS lead_name, b.user_id
     FROM reminders r
     JOIN leads l ON l.id = r.lead_id
     JOIN brands b ON b.id = r.brand_id
     WHERE r.brand_id=$1 AND r.channel='email' AND r.status='queued'
       AND l.status NOT IN ('booked','lost')
     ORDER BY r.created_at`,
    [brandId],
  );
  const result = { attempted: queued.length, sent: 0, stillQueued: 0, failed: 0 };
  for (const r of queued) {
    const sent = await sendEmail({ to: r.recipient, subject: r.subject, body: r.body });
    if (sent.status === "sent") {
      await query("UPDATE reminders SET status='sent', sent_at=now(), error=NULL WHERE id=$1", [r.id]);
      result.sent += 1;
      await logActivity(r.user_id, brandId, "followup_sent",
        `Queued follow-up email to ${r.lead_name || r.recipient} sent on retry.`, r.lead_id);
    } else if (sent.status === "queued") {
      result.stillQueued += 1;
    } else {
      await query("UPDATE reminders SET status='failed', error=$1 WHERE id=$2", [sent.error, r.id]);
      result.failed += 1;
    }
  }
  return result;
}

/** Cancel pending follow-ups when a lead is booked or lost. */
export async function cancelPendingReminders(brandId, leadId) {
  const rows = await query(
    `UPDATE reminders SET status='cancelled'
     WHERE brand_id=$1 AND lead_id=$2 AND status IN ('queued','whatsapp_task')
     RETURNING id`,
    [brandId, leadId],
  );
  return rows.length;
}

export async function countReadyFollowUps(brandId, today = dhakaToday()) {
  const rules = await query(
    "SELECT * FROM rules WHERE brand_id=$1 AND enabled=TRUE",
    [brandId],
  );
  const leads = await query(
    `SELECT id, status, (created_at AT TIME ZONE 'Asia/Dhaka')::date::text AS created_date
     FROM leads WHERE brand_id=$1 AND status NOT IN ('booked','lost')`,
    [brandId],
  );
  const existing = await query(
    "SELECT lead_id, rule_id FROM reminders WHERE brand_id=$1",
    [brandId],
  );
  const seen = new Set(existing.map((r) => `${r.lead_id}:${r.rule_id}`));
  let ready = 0;
  for (const lead of leads) {
    for (const rule of rules) {
      const d = followUpDecision({
        lead, rule, today,
        alreadyExists: seen.has(`${lead.id}:${rule.id}`),
      });
      if (d.create) ready += 1;
    }
  }
  return ready;
}
