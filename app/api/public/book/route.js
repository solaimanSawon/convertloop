import { NextResponse } from "next/server";
import { z } from "zod";
import { query, logActivity } from "@/lib/db";
import {
  dhakaToday,
  dhakaNowMinutes,
  isSlotAvailable,
  scoreLead,
  formatDate,
  formatTime,
} from "@/lib/domain";
import { checkOrigin, publicRateLimited } from "@/lib/auth";
import { runAutomationForBrand } from "@/lib/automation";

// Public appointment booking. Creates or links a lead (by phone/email within
// the brand), then the appointment. A partial unique index guarantees the
// same slot can never be double-booked, even under race conditions.
const schema = z.object({
  slug: z.string().trim().min(1).max(80),
  slot: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/, "Pick a date and time slot"),
  name: z.string().trim().min(1, "Name is required").max(200),
  phone: z.string().trim().max(40),
  email: z.string().trim().max(200).refine(
    (v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Invalid email"),
  service: z.string().trim().max(200),
  notes: z.string().trim().max(1000),
}).refine((v) => v.phone.replace(/\D/g, "").length >= 7 || v.email, {
  message: "Please provide a phone number or an email",
});

export async function POST(request) {
  if (!checkOrigin(request)) {
    return NextResponse.json({ error: "Bad origin" }, { status: 403 });
  }
  if (publicRateLimited(request, "book", 20)) {
    return NextResponse.json({ error: "Too many requests. Please wait a minute." }, { status: 429 });
  }
  const form = await request.formData();
  const slug = String(form.get("slug") || "");
  const back = new URL(`/book/${slug}`, request.url);
  const parsed = schema.safeParse({
    slug,
    slot: form.get("slot"),
    name: form.get("name"),
    phone: form.get("phone") || "",
    email: form.get("email") || "",
    service: form.get("service") || "",
    notes: form.get("notes") || "",
  });
  if (!parsed.success) {
    back.searchParams.set("error", parsed.error.issues[0].message);
    return NextResponse.redirect(back, 303);
  }
  const v = parsed.data;
  const [date, time] = v.slot.split(" ");

  const [brand] = await query(
    `SELECT id, user_id, name, slug, open_hour, close_hour, slot_minutes, work_days
     FROM brands WHERE slug = $1`,
    [v.slug],
  );
  if (!brand) return NextResponse.json({ error: "Brand not found" }, { status: 404 });

  const bookedRows = await query(
    `SELECT appt_date::text AS d, appt_time AS t FROM appointments
     WHERE brand_id=$1 AND status IN ('booked','confirmed') AND appt_date >= $2::date`,
    [brand.id, dhakaToday()],
  );
  const booked = new Set(bookedRows.map((r) => `${r.d} ${r.t}`));
  const available = isSlotAvailable({
    date, time,
    today: dhakaToday(),
    openHour: brand.open_hour,
    closeHour: brand.close_hour,
    slotMinutes: brand.slot_minutes,
    workDays: brand.work_days.split(",").map(Number),
    booked,
    nowMinutes: dhakaNowMinutes(),
  });
  if (!available) {
    back.searchParams.set("error", "That slot was just taken or is no longer available. Please pick another time.");
    return NextResponse.redirect(back, 303);
  }

  // Link to an existing lead by phone/email, otherwise create one.
  let [lead] = await query(
    `SELECT id FROM leads WHERE brand_id=$1
       AND (($2 <> '' AND phone=$2) OR ($3 <> '' AND lower(email)=lower($3)))
     ORDER BY created_at DESC LIMIT 1`,
    [brand.id, v.phone, v.email],
  );
  if (!lead) {
    const services = await query(
      "SELECT name FROM services WHERE brand_id=$1 AND active=TRUE",
      [brand.id],
    );
    const { score, breakdown } = scoreLead({
      budget: "", timeline: "As soon as possible",
      email: v.email, phone: v.phone, service: v.service,
      serviceMatch: services.some((s) => s.name === v.service),
      message: v.notes,
    });
    [lead] = await query(
      `INSERT INTO leads (brand_id, name, email, phone, service, timeline, message,
         score, score_breakdown, status, source)
       VALUES ($1,$2,$3,$4,$5,'As soon as possible',$6,$7,$8,'appointment','booking')
       RETURNING id`,
      [brand.id, v.name, v.email, v.phone, v.service, v.notes, score, JSON.stringify(breakdown)],
    );
  } else {
    await query(
      `UPDATE leads SET status = CASE WHEN status IN ('booked','lost') THEN status ELSE 'appointment' END,
         updated_at=now() WHERE id=$1`,
      [lead.id],
    );
  }

  try {
    await query(
      `INSERT INTO appointments (brand_id, lead_id, name, phone, email, service, appt_date, appt_time, status, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'booked',$9)`,
      [brand.id, lead.id, v.name, v.phone, v.email, v.service, date, time, v.notes],
    );
  } catch (err) {
    // Unique index fired: someone booked the same slot a moment earlier.
    back.searchParams.set("error", "That slot was just taken. Please pick another time.");
    return NextResponse.redirect(back, 303);
  }

  await logActivity(brand.user_id, brand.id, "appointment_booked",
    `${v.name} booked ${v.service || "an appointment"} at ${brand.name} on ${formatDate(date)} at ${formatTime(time)}.`,
    lead.id);
  await runAutomationForBrand(brand.id);

  back.searchParams.set(
    "notice",
    `Booked! ${brand.name} will see you on ${formatDate(date)} at ${formatTime(time)}. We will confirm shortly.`,
  );
  return NextResponse.redirect(back, 303);
}
