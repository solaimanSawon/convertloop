// Pure domain logic for ConvertLoop. No I/O, no imports — unit tested in tests/.

export const PLANS = {
  free: { label: "Free", price: 0, brandLimit: 1 },
  starter: { label: "Starter", price: 39, brandLimit: 3 },
  growth: { label: "Growth", price: 89, brandLimit: 10 },
  agency: { label: "Agency", price: 179, brandLimit: Infinity },
};

export const LEAD_STATUSES = [
  "new",
  "contacted",
  "qualified",
  "appointment",
  "booked",
  "lost",
];

export const BUDGET_OPTIONS = [
  "Under $500",
  "$500 – $2,000",
  "$2,000 – $10,000",
  "$10,000+",
  "Not sure yet",
];

export const TIMELINE_OPTIONS = [
  "As soon as possible",
  "Within 1 month",
  "Within 3 months",
  "Just researching",
];

// ---------- Dates (YYYY-MM-DD, Asia/Dhaka "today") ----------

export function dhakaToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Current time in Asia/Dhaka as minutes since midnight. */
export function dhakaNowMinutes(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === "hour").value);
  const m = Number(parts.find((p) => p.type === "minute").value);
  return h * 60 + m;
}

function toUtcMs(dateStr) {
  const [y, m, d] = String(dateStr).slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addDays(dateStr, days) {
  return new Date(toUtcMs(dateStr) + Number(days) * 86400000)
    .toISOString()
    .slice(0, 10);
}

export function diffDays(a, b) {
  return Math.round((toUtcMs(b) - toUtcMs(a)) / 86400000);
}

export function weekdayOf(dateStr) {
  return new Date(toUtcMs(dateStr)).getUTCDay(); // 0=Sunday
}

export function formatDate(dateStr) {
  if (!dateStr) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(toUtcMs(dateStr)));
}

export function formatDateTime(timestamp) {
  if (!timestamp) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(timestamp));
}

export function formatTime(hhmm) {
  const [h, m] = String(hhmm).split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${suffix}`;
}

// ---------- Lead scoring ----------

const BUDGET_POINTS = {
  "Under $500": 5,
  "$500 – $2,000": 15,
  "$2,000 – $10,000": 25,
  "$10,000+": 35,
  "Not sure yet": 10,
};
const TIMELINE_POINTS = {
  "As soon as possible": 30,
  "Within 1 month": 25,
  "Within 3 months": 15,
  "Just researching": 5,
};

/**
 * Score a lead 0–100 from budget, timeline, contact completeness,
 * service match and message detail. Returns { score, breakdown:[{label,points}] }.
 */
export function scoreLead({ budget, timeline, email, phone, service, serviceMatch, message }) {
  const breakdown = [];
  const add = (label, points) => breakdown.push({ label, points });

  add(`Budget: ${budget || "not given"}`, BUDGET_POINTS[budget] ?? 0);
  add(`Timeline: ${timeline || "not given"}`, TIMELINE_POINTS[timeline] ?? 0);
  add("Phone number provided", phone && String(phone).replace(/\D/g, "").length >= 7 ? 15 : 0);
  add("Email provided", email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? 10 : 0);
  add(
    service ? `Service match: ${service}` : "No service selected",
    service && serviceMatch ? 10 : service ? 4 : 0,
  );
  add("Detailed message", message && String(message).trim().length >= 20 ? 5 : 0);

  const score = Math.min(100, breakdown.reduce((a, b) => a + b.points, 0));
  return { score, breakdown };
}

export function scoreLabel(score) {
  if (score >= 70) return "hot";
  if (score >= 45) return "warm";
  return "cold";
}

// ---------- Templates ----------

export const TEMPLATE_VARIABLES = ["lead_name", "brand_name", "service", "booking_link"];

export function renderTemplate(template, vars) {
  return String(template ?? "").replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match,
  );
}

// ---------- Follow-up decision (idempotency core) ----------

/**
 * Decide whether a follow-up reminder should be created for one lead + rule.
 * scheduledFor = lead creation date + rule offset. Booked/lost leads never
 * get new follow-ups; an existing reminder for the pair blocks re-creation.
 */
export function followUpDecision({ lead, rule, today, alreadyExists }) {
  const scheduledFor = addDays(lead.created_date, rule.offset_days);
  if (!rule.enabled) return { create: false, reason: "rule_disabled", scheduledFor };
  if (lead.status === "booked" || lead.status === "lost")
    return { create: false, reason: `lead_${lead.status}`, scheduledFor };
  if (alreadyExists) return { create: false, reason: "already_created", scheduledFor };
  if (diffDays(scheduledFor, today) < 0)
    return { create: false, reason: "not_due_yet", scheduledFor };
  return { create: true, reason: "due", scheduledFor };
}

export function reminderKey(leadId, ruleId) {
  return `lead:${leadId}:rule:${ruleId}`;
}

// ---------- FAQ keyword matching ----------

const STOPWORDS = new Set([
  "the", "a", "an", "is", "are", "do", "does", "you", "your", "i", "me", "my",
  "what", "how", "when", "where", "can", "to", "of", "for", "and", "or", "in",
  "on", "it", "this", "that", "please", "hi", "hello",
]);

export function tokenize(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));
}

/**
 * Find the best FAQ for a question by keyword overlap.
 * Returns { faq, score } or null when nothing matches well enough.
 */
export function matchFaq(question, faqs) {
  const qTokens = new Set(tokenize(question));
  if (!qTokens.size || !faqs?.length) return null;
  let best = null;
  for (const faq of faqs) {
    const haystack = new Set([
      ...tokenize(faq.question),
      ...tokenize(faq.keywords || ""),
    ]);
    let score = 0;
    for (const t of qTokens) if (haystack.has(t)) score += 1;
    if (!best || score > best.score) best = { faq, score };
  }
  if (!best || best.score === 0) return null;
  // Require at least 2 matching words, or 1 when the question is very short.
  if (best.score < 2 && qTokens.size > 2) return null;
  return best;
}

// ---------- Appointment slots ----------

/**
 * Generate bookable slots for the next `days` days.
 * workDays: array of weekday numbers (0=Sunday). booked: Set of "YYYY-MM-DD HH:MM".
 * Past slots today (Dhaka time) are excluded.
 */
export function generateSlots({
  today,
  days = 7,
  openHour = 9,
  closeHour = 18,
  slotMinutes = 60,
  workDays = [1, 2, 3, 4, 5, 6],
  booked = new Set(),
  nowMinutes = 0,
}) {
  const result = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(today, i);
    if (!workDays.includes(weekdayOf(date))) continue;
    const times = [];
    for (let mins = openHour * 60; mins + slotMinutes <= closeHour * 60; mins += slotMinutes) {
      if (i === 0 && mins <= nowMinutes) continue; // already past today
      const hhmm = `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
      if (booked.has(`${date} ${hhmm}`)) continue;
      times.push(hhmm);
    }
    if (times.length) result.push({ date, times });
  }
  return result;
}

export function isSlotAvailable({ date, time, today, openHour, closeHour, slotMinutes, workDays, booked, nowMinutes }) {
  const slots = generateSlots({
    today, days: 7, openHour, closeHour, slotMinutes, workDays, booked, nowMinutes,
  });
  const day = slots.find((s) => s.date === date);
  return Boolean(day && day.times.includes(time));
}

// ---------- WhatsApp / slug ----------

export function whatsappLink(phone, message) {
  const digits = String(phone ?? "").replace(/\D/g, "");
  if (digits.length < 7) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function slugify(name) {
  return String(name ?? "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "brand";
}

// ---------- Default follow-up sequence ----------

export const DEFAULT_RULES = [
  {
    name: "Instant response",
    offset_days: 0,
    channel: "email",
    subject: "Thanks for contacting {{brand_name}}",
    body: "Hi {{lead_name}},\n\nThanks for your interest in {{service}} at {{brand_name}}. We have received your details and will get back to you shortly.\n\nWant to skip the wait? Book a time that suits you: {{booking_link}}\n\n— {{brand_name}}",
  },
  {
    name: "Day 1 check-in (WhatsApp)",
    offset_days: 1,
    channel: "whatsapp",
    subject: "Following up from {{brand_name}}",
    body: "Hi {{lead_name}}, this is {{brand_name}} following up on your enquiry about {{service}}. Happy to answer any questions — or book a slot here: {{booking_link}}",
  },
  {
    name: "Day 3 helpful nudge",
    offset_days: 3,
    channel: "email",
    subject: "Still thinking about {{service}}?",
    body: "Hi {{lead_name}},\n\nJust checking in from {{brand_name}}. If you are still interested in {{service}}, we would love to help.\n\nBook a convenient time here: {{booking_link}}\n\n— {{brand_name}}",
  },
  {
    name: "Day 7 last follow-up (WhatsApp)",
    offset_days: 7,
    channel: "whatsapp",
    subject: "Last check-in from {{brand_name}}",
    body: "Hi {{lead_name}}, last check-in from {{brand_name}} about {{service}}. If the timing is not right, no problem at all — whenever you are ready, you can book here: {{booking_link}}",
  },
];

export const DEFAULT_SERVICES = [
  { name: "General enquiry", description: "Tell us what you need and we will point you the right way.", price_hint: "" },
  { name: "Consultation", description: "A first conversation to understand your needs.", price_hint: "" },
];

export const DEFAULT_FAQS = [
  {
    question: "What are your opening hours?",
    answer: "We are open during the hours shown on our booking page. You can book a slot online any time.",
    keywords: "hours open opening time when",
  },
  {
    question: "How do I book an appointment?",
    answer: "Use the booking link on this page, pick a date and time that suits you, and we will confirm.",
    keywords: "book appointment schedule reserve slot",
  },
  {
    question: "Where are you located?",
    answer: "Please contact us and we will share our exact location and directions.",
    keywords: "location address where directions map",
  },
];
