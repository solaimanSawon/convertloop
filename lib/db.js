import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_RULES,
  DEFAULT_SERVICES,
  DEFAULT_FAQS,
  dhakaToday,
  addDays,
  scoreLead,
} from "./domain.js";
import { hashPassword, randomToken } from "./password.js";

// Database layer.
// - Production: PostgreSQL (Neon) via DATABASE_URL, using `pg`.
// - Local: embedded PGlite (real Postgres in WASM) in .data/, same SQL.
// - Production without DATABASE_URL fails loudly (unless ALLOW_LOCAL_DB=1)
//   instead of silently using ephemeral storage.

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  agency_name TEXT NOT NULL DEFAULT '',
  plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free','starter','growth','agency')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS brands (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  widget_key TEXT NOT NULL UNIQUE,
  accent TEXT NOT NULL DEFAULT '#b08d57',
  welcome_message TEXT NOT NULL DEFAULT 'Hi! How can we help you today?',
  open_hour INTEGER NOT NULL DEFAULT 9,
  close_hour INTEGER NOT NULL DEFAULT 18,
  slot_minutes INTEGER NOT NULL DEFAULT 60,
  work_days TEXT NOT NULL DEFAULT '1,2,3,4,5,6',
  ai_api_key_enc TEXT,
  ai_base_url TEXT NOT NULL DEFAULT '',
  ai_model TEXT NOT NULL DEFAULT '',
  twilio_sid_enc TEXT,
  twilio_token_enc TEXT,
  twilio_from TEXT NOT NULL DEFAULT '',
  agent_phone TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS services (
  id SERIAL PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_hint TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS faqs (
  id SERIAL PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  keywords TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS leads (
  id SERIAL PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  service TEXT NOT NULL DEFAULT '',
  budget TEXT NOT NULL DEFAULT '',
  timeline TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  score INTEGER NOT NULL DEFAULT 0,
  score_breakdown TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new','contacted','qualified','appointment','booked','lost')),
  source TEXT NOT NULL DEFAULT 'chat',
  assignee TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  conversation TEXT NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS appointments (
  id SERIAL PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  lead_id INTEGER REFERENCES leads(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  service TEXT NOT NULL DEFAULT '',
  appt_date DATE NOT NULL,
  appt_time TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'booked'
    CHECK (status IN ('booked','confirmed','cancelled','completed')),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_no_double_book
  ON appointments (brand_id, appt_date, appt_time)
  WHERE status IN ('booked','confirmed');
CREATE TABLE IF NOT EXISTS rules (
  id SERIAL PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  offset_days INTEGER NOT NULL DEFAULT 0,
  channel TEXT NOT NULL DEFAULT 'email' CHECK (channel IN ('email','whatsapp')),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  subject TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS reminders (
  id SERIAL PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  rule_id INTEGER NOT NULL REFERENCES rules(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  subject TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  recipient TEXT NOT NULL DEFAULT '',
  wa_link TEXT,
  error TEXT,
  scheduled_for DATE NOT NULL,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (lead_id, rule_id)
);
CREATE TABLE IF NOT EXISTS activity (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  brand_id INTEGER REFERENCES brands(id) ON DELETE CASCADE,
  lead_id INTEGER REFERENCES leads(id) ON DELETE SET NULL,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS call_logs (
  id SERIAL PRIMARY KEY,
  brand_id INTEGER NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'manual',
  result TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS upgrade_requests (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS login_attempts (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  ip TEXT NOT NULL DEFAULT '',
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_brands_user ON brands(user_id);
CREATE INDEX IF NOT EXISTS idx_leads_brand ON leads(brand_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_appointments_brand ON appointments(brand_id, appt_date);
CREATE INDEX IF NOT EXISTS idx_reminders_brand ON reminders(brand_id);
CREATE INDEX IF NOT EXISTS idx_activity_brand ON activity(brand_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_login_attempts ON login_attempts(email, attempted_at DESC);
`;

// Next.js bundles this module into several chunks; the backend must live on
// globalThis so every copy shares ONE connection (critical for PGlite).
const state = (globalThis.__convertloopDb ??= { rawQuery: null, initPromise: null });
let rawQuery = null;

async function createBackend() {
  if (process.env.DATABASE_URL) {
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
    return async (text, params = []) => (await pool.query(text, params)).rows;
  }
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_LOCAL_DB !== "1") {
    throw new Error(
      "ConvertLoop setup error: DATABASE_URL is not set. In production you must " +
        "set DATABASE_URL to a PostgreSQL database (e.g. Neon) so data persists. " +
        "Refusing to start with ephemeral local storage. For local verification " +
        "only, set ALLOW_LOCAL_DB=1. See DEPLOY.md.",
    );
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const dataDir = process.env.VERCEL ? "/tmp/convertloop-pglite" : path.join(process.cwd(), ".data", "pglite");
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new PGlite(dataDir);
  await db.waitReady;
  // Single connection: serialise queries so concurrent renders cannot interleave.
  let queue = Promise.resolve();
  return (text, params = []) => {
    const run = queue.then(async () => (await db.query(text, params)).rows);
    queue = run.catch(() => {});
    return run;
  };
}

async function init() {
  state.rawQuery = await createBackend();
  rawQuery = state.rawQuery;
  for (const stmt of SCHEMA.split(";").map((s) => s.trim()).filter(Boolean)) {
    await rawQuery(stmt);
  }
  if (process.env.SEED_DEMO !== "false") {
    await seedDemo();
  }
}

export async function query(text, params = []) {
  if (!state.initPromise) state.initPromise = init();
  await state.initPromise;
  return state.rawQuery(text, params);
}

export async function logActivity(userId, brandId, type, message, leadId = null) {
  await query(
    "INSERT INTO activity (user_id, brand_id, lead_id, type, message) VALUES ($1,$2,$3,$4,$5)",
    [userId, brandId, leadId, type, message],
  );
}

/** Create a brand with default services, FAQs and follow-up sequence. */
export async function createBrandWithDefaults(userId, { name, slug }) {
  const [brand] = await query(
    `INSERT INTO brands (user_id, name, slug, widget_key) VALUES ($1,$2,$3,$4) RETURNING *`,
    [userId, name, slug, randomToken(18)],
  );
  await seedBrandDefaults(brand.id);
  return brand;
}

export async function seedBrandDefaults(brandId) {
  for (let i = 0; i < DEFAULT_SERVICES.length; i++) {
    const s = DEFAULT_SERVICES[i];
    await query(
      "INSERT INTO services (brand_id, name, description, price_hint, sort_order) VALUES ($1,$2,$3,$4,$5)",
      [brandId, s.name, s.description, s.price_hint, i],
    );
  }
  for (let i = 0; i < DEFAULT_FAQS.length; i++) {
    const f = DEFAULT_FAQS[i];
    await query(
      "INSERT INTO faqs (brand_id, question, answer, keywords, sort_order) VALUES ($1,$2,$3,$4,$5)",
      [brandId, f.question, f.answer, f.keywords, i],
    );
  }
  for (let i = 0; i < DEFAULT_RULES.length; i++) {
    const r = DEFAULT_RULES[i];
    await query(
      `INSERT INTO rules (brand_id, name, offset_days, channel, enabled, subject, body, sort_order)
       VALUES ($1,$2,$3,$4,TRUE,$5,$6,$7)`,
      [brandId, r.name, r.offset_days, r.channel, r.subject, r.body, i],
    );
  }
}

// Demo agency with two fictional brands. Disable with SEED_DEMO=false.
async function seedDemo() {
  const existing = await rawQuery("SELECT id FROM users WHERE email = $1", [
    "demo@convertloop.app",
  ]);
  if (existing.length) return;

  const [user] = await rawQuery(
    `INSERT INTO users (email, password_hash, name, agency_name, plan)
     VALUES ($1,$2,$3,$4,'growth') RETURNING id`,
    ["demo@convertloop.app", await hashPassword("Demo@1234"), "Demo Owner", "Demo Growth Agency"],
  );
  const userId = user.id;
  const today = dhakaToday();

  const brandDefs = [
    {
      name: "BrightSmile Dental",
      slug: "brightsmile-dental",
      accent: "#3d7f7a",
      welcome: "Hi! Welcome to BrightSmile Dental. How can we help your smile today?",
      services: [
        ["Dental checkup & cleaning", "Full checkup, scaling and polish.", "From ৳1,500"],
        ["Teeth whitening", "Professional whitening in one visit.", "From ৳8,000"],
        ["Braces / aligners", "Orthodontic consultation and treatment plan.", "Consultation ৳1,000"],
        ["Root canal treatment", "Painless single-visit root canal where possible.", "From ৳6,000"],
      ],
      faqs: [
        ["How much does teeth whitening cost?", "Professional whitening starts from ৳8,000 depending on your teeth condition. A short checkup first is recommended.", "whitening cost price charge"],
        ["Do you accept walk-in patients?", "Walk-ins are welcome, but booking a slot means you will not have to wait.", "walk in walk-in without appointment"],
        ["Where is the clinic located?", "We are in Dhanmondi, Dhaka. Book a slot and we will send the exact address with directions.", "location address where clinic"],
        ["What are your opening hours?", "We are open Saturday to Thursday, 9 AM to 6 PM.", "hours open timing when"],
      ],
      leads: [
        // name, email, phone, service, budget, timeline, status, daysAgo, source
        ["Arif Rahman", "arif@example.com", "+8801700000011", "Teeth whitening", "$500 – $2,000", "As soon as possible", "new", 0, "chat"],
        ["Sharmin Akter", "sharmin@example.com", "+8801700000012", "Braces / aligners", "$2,000 – $10,000", "Within 1 month", "qualified", 2, "chat"],
        ["Tanvir Hasan", "", "+8801700000013", "Dental checkup & cleaning", "Under $500", "Within 3 months", "contacted", 4, "chat"],
        ["Farhana Islam", "farhana@example.com", "+8801700000014", "Root canal treatment", "$500 – $2,000", "As soon as possible", "booked", 6, "booking"],
        ["Rashed Karim", "rashed@example.com", "", "Teeth whitening", "Not sure yet", "Just researching", "lost", 9, "chat"],
        ["Mitu Chowdhury", "mitu@example.com", "+8801700000016", "Dental checkup & cleaning", "Under $500", "Within 1 month", "appointment", 1, "booking"],
      ],
    },
    {
      name: "HomeFix Services",
      slug: "homefix-services",
      accent: "#b08d57",
      welcome: "Hi! Need a repair or renovation at home? Tell us what is broken.",
      services: [
        ["Plumbing repair", "Leaks, blockages, fittings — same-day visits.", "Visit ৳500"],
        ["Electrical work", "Wiring, fans, lights, circuit issues.", "Visit ৳500"],
        ["AC servicing", "Deep clean, gas refill, installation.", "From ৳1,200"],
        ["Full home renovation", "Kitchen, bathroom and full-flat renovation.", "Free estimate"],
      ],
      faqs: [
        ["How fast can you come for an emergency?", "For plumbing and electrical emergencies inside Dhaka we usually reach within 2–4 hours in working hours.", "emergency urgent fast how soon"],
        ["Do you give a warranty on repairs?", "Yes, repairs carry a 30-day service warranty on workmanship.", "warranty guarantee"],
        ["Which areas do you cover?", "We cover all of Dhaka city. Outside Dhaka, renovation projects are taken case by case.", "area cover location where"],
        ["How much is a visit charge?", "The visit/inspection charge is ৳500, adjusted against the final bill if you proceed.", "visit charge cost price"],
      ],
      leads: [
        ["Kamrul Islam", "kamrul@example.com", "+8801700000021", "AC servicing", "Under $500", "As soon as possible", "new", 0, "chat"],
        ["Nasrin Sultana", "nasrin@example.com", "+8801700000022", "Full home renovation", "$10,000+", "Within 3 months", "qualified", 3, "chat"],
        ["Imran Hossain", "", "+8801700000023", "Plumbing repair", "Under $500", "Within 1 month", "booked", 5, "booking"],
        ["Sabbir Ahmed", "sabbir@example.com", "+8801700000024", "Electrical work", "$500 – $2,000", "Just researching", "contacted", 8, "chat"],
      ],
    },
  ];

  for (const def of brandDefs) {
    const [brand] = await rawQuery(
      `INSERT INTO brands (user_id, name, slug, widget_key, accent, welcome_message)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [userId, def.name, def.slug, randomToken(18), def.accent, def.welcome],
    );
    const brandId = brand.id;

    for (let i = 0; i < def.services.length; i++) {
      const [name, description, price] = def.services[i];
      await rawQuery(
        "INSERT INTO services (brand_id, name, description, price_hint, sort_order) VALUES ($1,$2,$3,$4,$5)",
        [brandId, name, description, price, i],
      );
    }
    for (let i = 0; i < def.faqs.length; i++) {
      const [q, a, k] = def.faqs[i];
      await rawQuery(
        "INSERT INTO faqs (brand_id, question, answer, keywords, sort_order) VALUES ($1,$2,$3,$4,$5)",
        [brandId, q, a, k, i],
      );
    }
    const ruleIds = [];
    for (let i = 0; i < DEFAULT_RULES.length; i++) {
      const r = DEFAULT_RULES[i];
      const [row] = await rawQuery(
        `INSERT INTO rules (brand_id, name, offset_days, channel, enabled, subject, body, sort_order)
         VALUES ($1,$2,$3,$4,TRUE,$5,$6,$7) RETURNING id`,
        [brandId, r.name, r.offset_days, r.channel, r.subject, r.body, i],
      );
      ruleIds.push(row.id);
    }

    const leadIds = [];
    for (const [name, email, phone, service, budget, timeline, status, daysAgo, source] of def.leads) {
      const { score, breakdown } = scoreLead({
        budget, timeline, email, phone, service, serviceMatch: true,
        message: "Seeded demo lead with a short message for scoring.",
      });
      const conversation = [
        { from: "bot", text: def.welcome },
        { from: "visitor", text: `I need: ${service}` },
        { from: "bot", text: "What budget range are you thinking?" },
        { from: "visitor", text: budget },
        { from: "bot", text: "When would you like to start?" },
        { from: "visitor", text: timeline },
      ];
      const [lead] = await rawQuery(
        `INSERT INTO leads (brand_id, name, email, phone, service, budget, timeline, message,
           score, score_breakdown, status, source, conversation, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,
                 now() - ($14::int || ' days')::interval, now() - ($14::int || ' days')::interval)
         RETURNING id`,
        [
          brandId, name, email, phone, service, budget, timeline,
          "Seeded demo lead (fictional).", score, JSON.stringify(breakdown),
          status, source, JSON.stringify(conversation), daysAgo,
        ],
      );
      leadIds.push({ id: lead.id, name, status, daysAgo, email, phone });
    }

    // Upcoming appointments for booked/appointment leads.
    const apptLeads = leadIds.filter((l) => l.status === "booked" || l.status === "appointment");
    for (let i = 0; i < apptLeads.length; i++) {
      const l = apptLeads[i];
      const defLead = def.leads.find((x) => x[0] === l.name);
      await rawQuery(
        `INSERT INTO appointments (brand_id, lead_id, name, phone, email, service, appt_date, appt_time, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          brandId, l.id, l.name, l.phone, l.email, defLead[3],
          addDays(today, i + 1), i % 2 === 0 ? "10:00" : "15:00",
          l.status === "booked" ? "confirmed" : "booked",
        ],
      );
    }

    // A little honest follow-up history: queued email + WhatsApp task
    // (nothing is marked "sent" in seed data).
    const activeLead = leadIds.find((l) => l.status === "qualified") || leadIds[0];
    if (activeLead) {
      await rawQuery(
        `INSERT INTO reminders (brand_id, lead_id, rule_id, channel, status, subject, body, recipient, error, scheduled_for)
         VALUES ($1,$2,$3,'email','queued',$4,$5,$6,'Email provider not configured',$7)
         ON CONFLICT (lead_id, rule_id) DO NOTHING`,
        [
          brandId, activeLead.id, ruleIds[0],
          `Thanks for contacting ${def.name}`,
          `Hi ${activeLead.name}, thanks for your interest. (Demo outbox entry.)`,
          activeLead.email, addDays(today, -activeLead.daysAgo),
        ],
      );
    }

    await rawQuery(
      "INSERT INTO activity (user_id, brand_id, type, message) VALUES ($1,$2,'seed',$3)",
      [userId, brandId, `Demo brand “${def.name}” created with sample services, FAQs and leads.`],
    );
  }
}
