"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { query, logActivity, createBrandWithDefaults } from "@/lib/db";
import { requireUser, destroySession, getCurrentBrand, getOwnedBrand, BRAND_COOKIE } from "@/lib/auth";
import { PLANS, LEAD_STATUSES, slugify, scoreLead } from "@/lib/domain";
import { randomToken } from "@/lib/password";
import { encryptSecret, appSecretConfigured } from "@/lib/secret";
import {
  runAutomationForBrand,
  retryQueuedEmails,
  cancelPendingReminders,
} from "@/lib/automation";
import { twilioBridgeCall } from "@/lib/integrations";

function fail(path, message) {
  redirect(`${path}?error=${encodeURIComponent(message)}`);
}
function formObject(formData) {
  return Object.fromEntries(formData.entries());
}

export async function logoutAction() {
  await destroySession();
  redirect("/");
}

// ---------------- Brand switching / management ----------------

export async function switchBrandAction(formData) {
  const user = await requireUser();
  const brandId = Number(formData.get("brand_id"));
  const brand = await getOwnedBrand(user.id, brandId);
  if (!brand) fail("/dashboard", "Brand not found");
  const jar = await cookies();
  jar.set(BRAND_COOKIE, String(brand.id), {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365,
  });
  redirect("/dashboard");
}

export async function createBrandAction(formData) {
  const user = await requireUser();
  const name = String(formData.get("name") || "").trim().slice(0, 200);
  if (!name) fail("/brands", "Brand name is required");
  const [{ n }] = await query(
    "SELECT COUNT(*)::int AS n FROM brands WHERE user_id=$1",
    [user.id],
  );
  const limit = PLANS[user.plan]?.brandLimit ?? 1;
  if (n >= limit) {
    fail(
      "/brands",
      `Your ${PLANS[user.plan].label} plan allows ${limit} brand(s). Request an upgrade in Settings to add more.`,
    );
  }
  let slug = slugify(formData.get("slug") || name);
  const taken = await query("SELECT id FROM brands WHERE slug=$1", [slug]);
  if (taken.length) slug = `${slug}-${randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, "")}`;
  const brand = await createBrandWithDefaults(user.id, { name, slug });
  await logActivity(user.id, brand.id, "brand_created", `Brand “${name}” created.`);
  const jar = await cookies();
  jar.set(BRAND_COOKIE, String(brand.id), {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365,
  });
  redirect(`/settings?notice=${encodeURIComponent(`Brand “${name}” created — set up branding, services and FAQs.`)}`);
}

export async function deleteBrandAction(formData) {
  const user = await requireUser();
  const brandId = Number(formData.get("brand_id"));
  const rows = await query(
    "DELETE FROM brands WHERE id=$1 AND user_id=$2 RETURNING name",
    [brandId, user.id],
  );
  if (rows.length) {
    const jar = await cookies();
    if (Number(jar.get(BRAND_COOKIE)?.value) === brandId) jar.delete(BRAND_COOKIE);
  }
  redirect(`/brands?notice=${encodeURIComponent("Brand deleted")}`);
}

export async function regenerateWidgetKeyAction() {
  const user = await requireUser();
  const { brand } = await getCurrentBrand(user);
  if (!brand) fail("/settings", "No brand selected");
  await query("UPDATE brands SET widget_key=$1, updated_at=now() WHERE id=$2 AND user_id=$3", [
    randomToken(18), brand.id, user.id,
  ]);
  redirect(`/settings?notice=${encodeURIComponent("Widget key regenerated — update your embed snippet.")}`);
}

// ---------------- Leads ----------------

const leadSchema = z.object({
  name: z.string().trim().min(1, "Lead name is required").max(200),
  email: z.string().trim().max(200).refine(
    (v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Invalid email"),
  phone: z.string().trim().max(40),
  service: z.string().trim().max(200),
  budget: z.string().trim().max(100),
  timeline: z.string().trim().max(100),
  message: z.string().trim().max(2000),
});

export async function createLeadAction(formData) {
  const user = await requireUser();
  const { brand } = await getCurrentBrand(user);
  if (!brand) fail("/leads", "Create a brand first");
  const parsed = leadSchema.safeParse(formObject(formData));
  if (!parsed.success) fail("/leads", parsed.error.issues[0].message);
  const v = parsed.data;
  const services = await query(
    "SELECT name FROM services WHERE brand_id=$1 AND active=TRUE",
    [brand.id],
  );
  const { score, breakdown } = scoreLead({
    ...v,
    serviceMatch: services.some((s) => s.name === v.service),
  });
  const [lead] = await query(
    `INSERT INTO leads (brand_id, name, email, phone, service, budget, timeline, message,
       score, score_breakdown, status, source)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'new','manual') RETURNING id`,
    [brand.id, v.name, v.email, v.phone, v.service, v.budget, v.timeline, v.message,
     score, JSON.stringify(breakdown)],
  );
  await logActivity(user.id, brand.id, "lead_created",
    `Lead added manually: ${v.name} (score ${score}).`, lead.id);
  await runAutomationForBrand(brand.id); // instant follow-up
  revalidatePath("/leads");
  redirect(`/leads/${lead.id}?notice=${encodeURIComponent("Lead added")}`);
}

export async function updateLeadAction(formData) {
  const user = await requireUser();
  const id = Number(formData.get("id"));
  const status = String(formData.get("status") || "");
  if (!LEAD_STATUSES.includes(status)) fail(`/leads/${id}`, "Invalid status");
  const assignee = String(formData.get("assignee") || "").trim().slice(0, 200);
  const notes = String(formData.get("notes") || "").trim().slice(0, 4000);

  const [lead] = await query(
    `SELECT l.id, l.brand_id, l.name, l.status FROM leads l
     JOIN brands b ON b.id=l.brand_id
     WHERE l.id=$1 AND b.user_id=$2`,
    [id, user.id],
  );
  if (!lead) fail("/leads", "Lead not found");

  await query(
    "UPDATE leads SET status=$1, assignee=$2, notes=$3, updated_at=now() WHERE id=$4",
    [status, assignee, notes, id],
  );
  if ((status === "booked" || status === "lost") && lead.status !== status) {
    const cancelled = await cancelPendingReminders(lead.brand_id, id);
    await logActivity(user.id, lead.brand_id, `lead_${status}`,
      `${lead.name} marked ${status}. ${cancelled} pending follow-up(s) cancelled.`, id);
  } else if (lead.status !== status) {
    await logActivity(user.id, lead.brand_id, "lead_status",
      `${lead.name} moved from ${lead.status} to ${status}.`, id);
  }
  revalidatePath("/leads");
  redirect(`/leads/${id}?notice=${encodeURIComponent("Lead saved")}`);
}

export async function deleteLeadAction(formData) {
  const user = await requireUser();
  const id = Number(formData.get("id"));
  await query(
    `DELETE FROM leads WHERE id=$1 AND brand_id IN (SELECT id FROM brands WHERE user_id=$2)`,
    [id, user.id],
  );
  redirect(`/leads?notice=${encodeURIComponent("Lead deleted")}`);
}

export async function logCallAction(formData) {
  const user = await requireUser();
  const id = Number(formData.get("id"));
  const result = String(formData.get("result") || "").trim().slice(0, 200);
  const note = String(formData.get("note") || "").trim().slice(0, 2000);
  const [lead] = await query(
    `SELECT l.id, l.brand_id, l.name FROM leads l JOIN brands b ON b.id=l.brand_id
     WHERE l.id=$1 AND b.user_id=$2`,
    [id, user.id],
  );
  if (!lead) fail("/leads", "Lead not found");
  await query(
    "INSERT INTO call_logs (brand_id, lead_id, kind, result, note) VALUES ($1,$2,'manual',$3,$4)",
    [lead.brand_id, id, result, note],
  );
  await logActivity(user.id, lead.brand_id, "call_logged",
    `Call logged for ${lead.name}${result ? `: ${result}` : ""}.`, id);
  redirect(`/leads/${id}?notice=${encodeURIComponent("Call logged")}`);
}

export async function twilioCallAction(formData) {
  const user = await requireUser();
  const id = Number(formData.get("id"));
  const [lead] = await query(
    `SELECT l.id, l.brand_id, l.name, l.phone, b.name AS brand_name
     FROM leads l JOIN brands b ON b.id=l.brand_id
     WHERE l.id=$1 AND b.user_id=$2`,
    [id, user.id],
  );
  if (!lead) fail("/leads", "Lead not found");
  const brand = await getOwnedBrand(user.id, lead.brand_id);
  const result = await twilioBridgeCall(brand, lead);
  await query(
    "INSERT INTO call_logs (brand_id, lead_id, kind, result, note) VALUES ($1,$2,'twilio',$3,$4)",
    [lead.brand_id, id, result.ok ? "started" : "not_started", result.detail],
  );
  if (!result.ok) fail(`/leads/${id}`, result.detail);
  await logActivity(user.id, lead.brand_id, "call_started",
    `Twilio bridge call started for ${lead.name}.`, id);
  redirect(`/leads/${id}?notice=${encodeURIComponent(result.detail)}`);
}

// ---------------- Services & FAQs ----------------

export async function createServiceAction(formData) {
  const user = await requireUser();
  const { brand } = await getCurrentBrand(user);
  if (!brand) fail("/knowledge", "Create a brand first");
  const name = String(formData.get("name") || "").trim().slice(0, 200);
  if (!name) fail("/knowledge", "Service name is required");
  const [{ next }] = await query(
    "SELECT COALESCE(MAX(sort_order),-1)+1 AS next FROM services WHERE brand_id=$1",
    [brand.id],
  );
  await query(
    "INSERT INTO services (brand_id, name, description, price_hint, sort_order) VALUES ($1,$2,$3,$4,$5)",
    [brand.id, name,
     String(formData.get("description") || "").trim().slice(0, 1000),
     String(formData.get("price_hint") || "").trim().slice(0, 100), next],
  );
  redirect(`/knowledge?notice=${encodeURIComponent("Service added")}`);
}

export async function updateServiceAction(formData) {
  const user = await requireUser();
  const id = Number(formData.get("id"));
  const name = String(formData.get("name") || "").trim().slice(0, 200);
  if (!name) fail("/knowledge", "Service name is required");
  await query(
    `UPDATE services SET name=$1, description=$2, price_hint=$3, active=$4
     WHERE id=$5 AND brand_id IN (SELECT id FROM brands WHERE user_id=$6)`,
    [name,
     String(formData.get("description") || "").trim().slice(0, 1000),
     String(formData.get("price_hint") || "").trim().slice(0, 100),
     formData.get("active") === "on", id, user.id],
  );
  redirect(`/knowledge?notice=${encodeURIComponent("Service saved")}`);
}

export async function deleteServiceAction(formData) {
  const user = await requireUser();
  await query(
    `DELETE FROM services WHERE id=$1 AND brand_id IN (SELECT id FROM brands WHERE user_id=$2)`,
    [Number(formData.get("id")), user.id],
  );
  redirect(`/knowledge?notice=${encodeURIComponent("Service deleted")}`);
}

export async function createFaqAction(formData) {
  const user = await requireUser();
  const { brand } = await getCurrentBrand(user);
  if (!brand) fail("/knowledge", "Create a brand first");
  const question = String(formData.get("question") || "").trim().slice(0, 500);
  const answer = String(formData.get("answer") || "").trim().slice(0, 4000);
  if (!question || !answer) fail("/knowledge", "Question and answer are required");
  const [{ next }] = await query(
    "SELECT COALESCE(MAX(sort_order),-1)+1 AS next FROM faqs WHERE brand_id=$1",
    [brand.id],
  );
  await query(
    "INSERT INTO faqs (brand_id, question, answer, keywords, sort_order) VALUES ($1,$2,$3,$4,$5)",
    [brand.id, question, answer,
     String(formData.get("keywords") || "").trim().slice(0, 500), next],
  );
  redirect(`/knowledge?notice=${encodeURIComponent("FAQ added")}`);
}

export async function updateFaqAction(formData) {
  const user = await requireUser();
  const question = String(formData.get("question") || "").trim().slice(0, 500);
  const answer = String(formData.get("answer") || "").trim().slice(0, 4000);
  if (!question || !answer) fail("/knowledge", "Question and answer are required");
  await query(
    `UPDATE faqs SET question=$1, answer=$2, keywords=$3
     WHERE id=$4 AND brand_id IN (SELECT id FROM brands WHERE user_id=$5)`,
    [question, answer,
     String(formData.get("keywords") || "").trim().slice(0, 500),
     Number(formData.get("id")), user.id],
  );
  redirect(`/knowledge?notice=${encodeURIComponent("FAQ saved")}`);
}

export async function deleteFaqAction(formData) {
  const user = await requireUser();
  await query(
    `DELETE FROM faqs WHERE id=$1 AND brand_id IN (SELECT id FROM brands WHERE user_id=$2)`,
    [Number(formData.get("id")), user.id],
  );
  redirect(`/knowledge?notice=${encodeURIComponent("FAQ deleted")}`);
}

// ---------------- Appointments ----------------

export async function updateAppointmentAction(formData) {
  const user = await requireUser();
  const id = Number(formData.get("id"));
  const status = String(formData.get("status") || "");
  if (!["booked", "confirmed", "cancelled", "completed"].includes(status)) {
    fail("/appointments", "Invalid status");
  }
  const [appt] = await query(
    `SELECT a.id, a.brand_id, a.lead_id, a.name FROM appointments a
     JOIN brands b ON b.id=a.brand_id WHERE a.id=$1 AND b.user_id=$2`,
    [id, user.id],
  );
  if (!appt) fail("/appointments", "Appointment not found");
  await query("UPDATE appointments SET status=$1 WHERE id=$2", [status, id]);
  if (status === "completed" && appt.lead_id) {
    await query(
      "UPDATE leads SET status='booked', updated_at=now() WHERE id=$1 AND status NOT IN ('booked','lost')",
      [appt.lead_id],
    );
    await cancelPendingReminders(appt.brand_id, appt.lead_id);
  }
  await logActivity(user.id, appt.brand_id, "appointment_status",
    `Appointment for ${appt.name} marked ${status}.`, appt.lead_id);
  redirect(`/appointments?notice=${encodeURIComponent(`Appointment ${status}`)}`);
}

// ---------------- Automation rules ----------------

const ruleSchema = z.object({
  name: z.string().trim().min(1).max(200),
  offset_days: z.coerce.number().int().min(0).max(365),
  channel: z.enum(["email", "whatsapp"]),
  subject: z.string().trim().max(300),
  body: z.string().trim().min(1, "Message body is required").max(4000),
});

export async function updateRuleAction(formData) {
  const user = await requireUser();
  const parsed = ruleSchema.safeParse(formObject(formData));
  if (!parsed.success) fail("/automation", parsed.error.issues[0].message);
  const r = parsed.data;
  const rows = await query(
    `UPDATE rules SET name=$1, offset_days=$2, channel=$3, subject=$4, body=$5,
       enabled=$6, updated_at=now()
     WHERE id=$7 AND brand_id IN (SELECT id FROM brands WHERE user_id=$8) RETURNING id`,
    [r.name, r.offset_days, r.channel, r.subject, r.body,
     formData.get("enabled") === "on", Number(formData.get("id")), user.id],
  );
  if (!rows.length) fail("/automation", "Rule not found");
  redirect(`/automation?notice=${encodeURIComponent("Rule saved")}`);
}

export async function createRuleAction(formData) {
  const user = await requireUser();
  const { brand } = await getCurrentBrand(user);
  if (!brand) fail("/automation", "Create a brand first");
  const parsed = ruleSchema.safeParse(formObject(formData));
  if (!parsed.success) fail("/automation", parsed.error.issues[0].message);
  const r = parsed.data;
  const [{ next }] = await query(
    "SELECT COALESCE(MAX(sort_order),-1)+1 AS next FROM rules WHERE brand_id=$1",
    [brand.id],
  );
  await query(
    `INSERT INTO rules (brand_id, name, offset_days, channel, enabled, subject, body, sort_order)
     VALUES ($1,$2,$3,$4,TRUE,$5,$6,$7)`,
    [brand.id, r.name, r.offset_days, r.channel, r.subject, r.body, next],
  );
  redirect(`/automation?notice=${encodeURIComponent("Rule added")}`);
}

export async function deleteRuleAction(formData) {
  const user = await requireUser();
  await query(
    `DELETE FROM rules WHERE id=$1 AND brand_id IN (SELECT id FROM brands WHERE user_id=$2)`,
    [Number(formData.get("id")), user.id],
  );
  redirect(`/automation?notice=${encodeURIComponent("Rule deleted")}`);
}

export async function runAutomationAction() {
  const user = await requireUser();
  const { brand } = await getCurrentBrand(user);
  if (!brand) fail("/automation", "Create a brand first");
  const r = await runAutomationForBrand(brand.id);
  await logActivity(user.id, brand.id, "automation_run",
    `Automation run for ${brand.name}: ${r.created} follow-up(s) created — ${r.sent} emailed, ${r.queued} queued, ${r.whatsapp} WhatsApp task(s), ${r.failed} failed.`);
  revalidatePath("/dashboard");
  redirect(
    `/automation?notice=${encodeURIComponent(
      `Automation run complete: ${r.created} new follow-up(s), ${r.sent} emailed, ${r.queued} queued in Outbox, ${r.whatsapp} WhatsApp task(s), ${r.failed} failed.`)}`,
  );
}

export async function retryQueuedAction() {
  const user = await requireUser();
  const { brand } = await getCurrentBrand(user);
  if (!brand) fail("/automation", "Create a brand first");
  const r = await retryQueuedEmails(brand.id);
  const msg = r.attempted === 0
    ? "No queued emails in the Outbox."
    : `Retry complete: ${r.sent} sent, ${r.stillQueued} still queued (email provider not configured), ${r.failed} failed.`;
  redirect(`/automation?notice=${encodeURIComponent(msg)}`);
}

// ---------------- Settings ----------------

export async function updateAccountAction(formData) {
  const user = await requireUser();
  const name = String(formData.get("name") || "").trim().slice(0, 200);
  const agency = String(formData.get("agency_name") || "").trim().slice(0, 200);
  await query("UPDATE users SET name=$1, agency_name=$2 WHERE id=$3", [name, agency, user.id]);
  redirect(`/settings?notice=${encodeURIComponent("Account saved")}`);
}

export async function updateBrandAction(formData) {
  const user = await requireUser();
  const { brand } = await getCurrentBrand(user);
  if (!brand) fail("/settings", "Create a brand first");
  const name = String(formData.get("name") || "").trim().slice(0, 200);
  const slug = slugify(formData.get("slug") || name);
  const accent = String(formData.get("accent") || "#b08d57").trim();
  const welcome = String(formData.get("welcome_message") || "").trim().slice(0, 500);
  const openHour = Math.min(23, Math.max(0, Number(formData.get("open_hour")) || 9));
  const closeHour = Math.min(24, Math.max(openHour + 1, Number(formData.get("close_hour")) || 18));
  const slotMinutes = [15, 30, 45, 60, 90, 120].includes(Number(formData.get("slot_minutes")))
    ? Number(formData.get("slot_minutes")) : 60;
  const workDays = formData.getAll("work_days").map(Number)
    .filter((d) => d >= 0 && d <= 6);
  if (!name) fail("/settings", "Brand name is required");
  if (!/^#[0-9a-fA-F]{6}$/.test(accent)) fail("/settings", "Accent must be a hex colour like #b08d57");
  const taken = await query("SELECT id FROM brands WHERE slug=$1 AND id<>$2", [slug, brand.id]);
  if (taken.length) fail("/settings", `The slug “${slug}” is already taken`);
  await query(
    `UPDATE brands SET name=$1, slug=$2, accent=$3, welcome_message=$4,
       open_hour=$5, close_hour=$6, slot_minutes=$7, work_days=$8, updated_at=now()
     WHERE id=$9 AND user_id=$10`,
    [name, slug, accent, welcome, openHour, closeHour, slotMinutes,
     (workDays.length ? workDays : [1,2,3,4,5,6]).join(","), brand.id, user.id],
  );
  redirect(`/settings?notice=${encodeURIComponent("Brand settings saved")}`);
}

export async function saveAiKeyAction(formData) {
  const user = await requireUser();
  const { brand } = await getCurrentBrand(user);
  if (!brand) fail("/settings", "Create a brand first");
  const apiKey = String(formData.get("ai_api_key") || "").trim();
  const baseUrl = String(formData.get("ai_base_url") || "").trim().slice(0, 300);
  const model = String(formData.get("ai_model") || "").trim().slice(0, 100);
  if (apiKey) {
    if (!appSecretConfigured()) {
      fail("/settings", "APP_SECRET is not set on the server, so API keys cannot be stored securely yet. See DEPLOY.md.");
    }
    await query(
      "UPDATE brands SET ai_api_key_enc=$1, ai_base_url=$2, ai_model=$3, updated_at=now() WHERE id=$4 AND user_id=$5",
      [encryptSecret(apiKey), baseUrl, model, brand.id, user.id],
    );
  } else {
    await query(
      "UPDATE brands SET ai_base_url=$1, ai_model=$2, updated_at=now() WHERE id=$3 AND user_id=$4",
      [baseUrl, model, brand.id, user.id],
    );
  }
  redirect(`/settings?notice=${encodeURIComponent("AI settings saved. Your key is stored encrypted and never shown again.")}`);
}

export async function removeAiKeyAction() {
  const user = await requireUser();
  const { brand } = await getCurrentBrand(user);
  if (!brand) fail("/settings", "Create a brand first");
  await query(
    "UPDATE brands SET ai_api_key_enc=NULL, updated_at=now() WHERE id=$1 AND user_id=$2",
    [brand.id, user.id],
  );
  redirect(`/settings?notice=${encodeURIComponent("AI key removed — chat falls back to FAQ matching.")}`);
}

export async function saveTwilioAction(formData) {
  const user = await requireUser();
  const { brand } = await getCurrentBrand(user);
  if (!brand) fail("/settings", "Create a brand first");
  const sid = String(formData.get("twilio_sid") || "").trim();
  const token = String(formData.get("twilio_token") || "").trim();
  const from = String(formData.get("twilio_from") || "").trim().slice(0, 40);
  const agentPhone = String(formData.get("agent_phone") || "").trim().slice(0, 40);
  if ((sid || token) && !appSecretConfigured()) {
    fail("/settings", "APP_SECRET is not set on the server, so Twilio credentials cannot be stored securely yet. See DEPLOY.md.");
  }
  if (sid && token) {
    await query(
      `UPDATE brands SET twilio_sid_enc=$1, twilio_token_enc=$2, twilio_from=$3,
         agent_phone=$4, updated_at=now() WHERE id=$5 AND user_id=$6`,
      [encryptSecret(sid), encryptSecret(token), from, agentPhone, brand.id, user.id],
    );
  } else {
    await query(
      "UPDATE brands SET twilio_from=$1, agent_phone=$2, updated_at=now() WHERE id=$3 AND user_id=$4",
      [from, agentPhone, brand.id, user.id],
    );
  }
  redirect(`/settings?notice=${encodeURIComponent("Calling settings saved. Credentials are stored encrypted and never shown again.")}`);
}

export async function removeTwilioAction() {
  const user = await requireUser();
  const { brand } = await getCurrentBrand(user);
  if (!brand) fail("/settings", "Create a brand first");
  await query(
    "UPDATE brands SET twilio_sid_enc=NULL, twilio_token_enc=NULL, updated_at=now() WHERE id=$1 AND user_id=$2",
    [brand.id, user.id],
  );
  redirect(`/settings?notice=${encodeURIComponent("Twilio credentials removed.")}`);
}

export async function requestUpgradeAction(formData) {
  const user = await requireUser();
  const plan = String(formData.get("plan") || "");
  if (!PLANS[plan] || plan === "free") fail("/settings", "Choose a paid plan to request");
  await query(
    "INSERT INTO upgrade_requests (user_id, plan, message) VALUES ($1,$2,$3)",
    [user.id, plan, `Upgrade requested from ${user.plan} to ${plan}`],
  );
  redirect(
    `/settings?notice=${encodeURIComponent(
      `Upgrade to ${PLANS[plan].label} requested. We will contact you at ${user.email} to arrange it — no payment taken.`)}`,
  );
}
