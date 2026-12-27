import { NextResponse } from "next/server";
import { z } from "zod";
import { query, logActivity } from "@/lib/db";
import { scoreLead, BUDGET_OPTIONS, TIMELINE_OPTIONS } from "@/lib/domain";
import { publicRateLimited } from "@/lib/auth";
import { runAutomationForBrand } from "@/lib/automation";

// Public chatbot completion: creates a scored Lead for the brand and triggers
// the instant follow-up. No auth; rate-limited; exposes nothing but success.
const schema = z.object({
  slug: z.string().trim().min(1).max(80),
  service: z.string().trim().max(200),
  budget: z.enum(BUDGET_OPTIONS),
  timeline: z.enum(TIMELINE_OPTIONS),
  name: z.string().trim().min(1, "Name is required").max(200),
  phone: z.string().trim().max(40),
  email: z.string().trim().max(200).refine(
    (v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Invalid email"),
  message: z.string().trim().max(2000).default(""),
  conversation: z
    .array(z.object({
      from: z.enum(["bot", "visitor"]),
      text: z.string().max(1000),
    }))
    .max(50)
    .default([]),
}).refine((v) => v.phone.replace(/\D/g, "").length >= 7 || v.email, {
  message: "Please provide a phone number or an email so we can contact you",
});

export async function POST(request) {
  if (publicRateLimited(request, "chat", 20)) {
    return NextResponse.json({ error: "Too many requests. Please wait a minute." }, { status: 429 });
  }
  let payload;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  }
  const v = parsed.data;

  const [brand] = await query(
    "SELECT id, user_id, name, slug FROM brands WHERE slug = $1",
    [v.slug],
  );
  if (!brand) return NextResponse.json({ error: "Brand not found" }, { status: 404 });

  const services = await query(
    "SELECT name FROM services WHERE brand_id=$1 AND active=TRUE",
    [brand.id],
  );
  const { score, breakdown } = scoreLead({
    budget: v.budget,
    timeline: v.timeline,
    email: v.email,
    phone: v.phone,
    service: v.service,
    serviceMatch: services.some((s) => s.name === v.service),
    message: v.message,
  });

  const [lead] = await query(
    `INSERT INTO leads (brand_id, name, email, phone, service, budget, timeline, message,
       score, score_breakdown, status, source, conversation)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'new','chat',$11) RETURNING id`,
    [brand.id, v.name, v.email, v.phone, v.service, v.budget, v.timeline, v.message,
     score, JSON.stringify(breakdown), JSON.stringify(v.conversation)],
  );
  await logActivity(brand.user_id, brand.id, "lead_created",
    `New chat lead for ${brand.name}: ${v.name} — ${v.service} (score ${score}).`, lead.id);

  // Instant-response follow-up (and any other due steps) right away.
  const automation = await runAutomationForBrand(brand.id);

  return NextResponse.json({
    ok: true,
    score,
    message: `Thanks ${v.name}! ${brand.name} has your details and will contact you shortly.`,
    bookingPath: `/book/${brand.slug}`,
    automation: { created: automation.created },
  });
}
