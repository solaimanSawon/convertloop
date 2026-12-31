import { test } from "node:test";
import assert from "node:assert/strict";
import {
  scoreLead,
  scoreLabel,
  renderTemplate,
  followUpDecision,
  reminderKey,
  matchFaq,
  generateSlots,
  isSlotAvailable,
  dhakaToday,
  addDays,
  formatDateTime,
  slugify,
  whatsappLink,
  PLANS,
  DEFAULT_RULES,
} from "../lib/domain.js";

// ---- Lead scoring ----
test("scoreLead gives a hot lead a high score with breakdown", () => {
  const { score, breakdown } = scoreLead({
    budget: "$10,000+",
    timeline: "As soon as possible",
    email: "a@example.com",
    phone: "+8801700000001",
    service: "Teeth whitening",
    serviceMatch: true,
    message: "I need this done before my wedding next month please.",
  });
  // 35 + 30 + 15 + 10 + 10 + 5 = 105, capped at 100
  assert.equal(score, 100);
  assert.equal(breakdown.length, 6);
  assert.equal(scoreLabel(score), "hot");
});

test("scoreLead scores a cold researching lead low", () => {
  const { score } = scoreLead({
    budget: "Not sure yet",
    timeline: "Just researching",
    email: "",
    phone: "",
    service: "Something else",
    serviceMatch: false,
    message: "",
  });
  assert.equal(score, 10 + 5 + 0 + 0 + 4 + 0);
  assert.equal(scoreLabel(score), "cold");
});

test("scoreLead rewards contact completeness", () => {
  const base = { budget: "$500 – $2,000", timeline: "Within 1 month", service: "X", serviceMatch: true, message: "" };
  const noContact = scoreLead({ ...base, email: "", phone: "" }).score;
  const both = scoreLead({ ...base, email: "a@b.com", phone: "+8801700000001" }).score;
  assert.equal(both - noContact, 25);
});

test("scoreLabel thresholds", () => {
  assert.equal(scoreLabel(70), "hot");
  assert.equal(scoreLabel(69), "warm");
  assert.equal(scoreLabel(45), "warm");
  assert.equal(scoreLabel(44), "cold");
});

// ---- Templates ----
test("renderTemplate replaces follow-up variables", () => {
  const out = renderTemplate(
    "Hi {{lead_name}}, {{brand_name}} re {{service}}: {{booking_link}}",
    {
      lead_name: "Arif",
      brand_name: "BrightSmile Dental",
      service: "Teeth whitening",
      booking_link: "https://example.com/book/brightsmile-dental",
    },
  );
  assert.equal(
    out,
    "Hi Arif, BrightSmile Dental re Teeth whitening: https://example.com/book/brightsmile-dental",
  );
});

test("renderTemplate leaves unknown placeholders untouched", () => {
  assert.equal(renderTemplate("{{ lead_name }} {{nope}}", { lead_name: "A" }), "A {{nope}}");
});

// ---- Follow-up decision / idempotency ----
const lead = { status: "new", created_date: "2026-12-20" };
const rule = (offset_days, enabled = true) => ({ offset_days, enabled });

test("followUpDecision: instant rule fires on creation day", () => {
  const d = followUpDecision({ lead, rule: rule(0), today: "2026-12-20", alreadyExists: false });
  assert.deepEqual(d, { create: true, reason: "due", scheduledFor: "2026-12-20" });
});

test("followUpDecision: day-3 rule not due on day 1, due on day 3", () => {
  assert.equal(
    followUpDecision({ lead, rule: rule(3), today: "2026-12-21", alreadyExists: false }).create,
    false,
  );
  const d = followUpDecision({ lead, rule: rule(3), today: "2026-12-23", alreadyExists: false });
  assert.equal(d.create, true);
  assert.equal(d.scheduledFor, "2026-12-23");
});

test("followUpDecision is idempotent when a reminder already exists", () => {
  const d = followUpDecision({ lead, rule: rule(0), today: "2026-12-26", alreadyExists: true });
  assert.equal(d.create, false);
  assert.equal(d.reason, "already_created");
});

test("followUpDecision never fires for booked or lost leads", () => {
  for (const status of ["booked", "lost"]) {
    const d = followUpDecision({
      lead: { status, created_date: "2026-12-01" },
      rule: rule(7),
      today: "2026-12-26",
      alreadyExists: false,
    });
    assert.equal(d.create, false, status);
    assert.equal(d.reason, `lead_${status}`);
  }
});

test("followUpDecision respects disabled rules and active statuses", () => {
  assert.equal(
    followUpDecision({ lead, rule: rule(0, false), today: "2026-12-26", alreadyExists: false }).reason,
    "rule_disabled",
  );
  for (const status of ["new", "contacted", "qualified", "appointment"]) {
    assert.equal(
      followUpDecision({
        lead: { status, created_date: "2026-12-20" },
        rule: rule(1),
        today: "2026-12-26",
        alreadyExists: false,
      }).create,
      true,
      status,
    );
  }
});

test("reminderKey is stable per lead+rule", () => {
  assert.equal(reminderKey(3, 7), "lead:3:rule:7");
  assert.notEqual(reminderKey(3, 7), reminderKey(3, 8));
});

// ---- FAQ matching ----
const faqs = [
  { question: "How much does teeth whitening cost?", answer: "From ৳8,000.", keywords: "whitening cost price" },
  { question: "Where is the clinic located?", answer: "Dhanmondi, Dhaka.", keywords: "location address where" },
  { question: "What are your opening hours?", answer: "Sat–Thu 9–6.", keywords: "hours open timing" },
];

test("matchFaq finds the right FAQ by keywords", () => {
  const m = matchFaq("What is the cost of whitening?", faqs);
  assert.equal(m.faq.answer, "From ৳8,000.");
});

test("matchFaq matches location questions", () => {
  const m = matchFaq("Where are you located, what is the address?", faqs);
  assert.equal(m.faq.answer, "Dhanmondi, Dhaka.");
});

test("matchFaq returns null for unrelated questions", () => {
  assert.equal(matchFaq("Do you sell bicycles and motorbikes?", faqs), null);
  assert.equal(matchFaq("", faqs), null);
});

// ---- Slots / no double-booking ----
test("generateSlots respects working hours and days", () => {
  // 2026-12-26 is a Saturday. Work Mon–Sat, 9–12, hourly.
  const slots = generateSlots({
    today: "2026-12-26", days: 3, openHour: 9, closeHour: 12,
    slotMinutes: 60, workDays: [1, 2, 3, 4, 5, 6], nowMinutes: 0,
  });
  assert.deepEqual(slots.map((s) => s.date), ["2026-12-26", "2026-12-28"]); // Sunday skipped
  assert.deepEqual(slots[0].times, ["09:00", "10:00", "11:00"]);
});

test("generateSlots excludes booked and past slots", () => {
  const slots = generateSlots({
    today: "2026-12-26", days: 1, openHour: 9, closeHour: 13,
    slotMinutes: 60, workDays: [6],
    booked: new Set(["2026-12-26 11:00"]),
    nowMinutes: 9 * 60 + 30, // 09:30 Dhaka — 09:00 slot is past
  });
  assert.deepEqual(slots[0].times, ["10:00", "12:00"]);
});

test("isSlotAvailable blocks double-booking the same slot", () => {
  const base = {
    today: "2026-12-26", openHour: 9, closeHour: 18, slotMinutes: 60,
    workDays: [1, 2, 3, 4, 5, 6], nowMinutes: 0,
  };
  assert.equal(
    isSlotAvailable({ ...base, date: "2026-12-28", time: "10:00", booked: new Set() }),
    true,
  );
  assert.equal(
    isSlotAvailable({
      ...base, date: "2026-12-28", time: "10:00",
      booked: new Set(["2026-12-28 10:00"]),
    }),
    false,
  );
  // Outside working hours / closed day
  assert.equal(
    isSlotAvailable({ ...base, date: "2026-12-28", time: "19:00", booked: new Set() }),
    false,
  );
  assert.equal(
    isSlotAvailable({ ...base, date: "2026-12-27", time: "10:00", booked: new Set() }),
    false,
  );
});

// ---- Misc ----
test("dhakaToday uses Asia/Dhaka, not UTC", () => {
  assert.equal(dhakaToday(new Date("2026-12-26T20:30:00Z")), "2026-12-27");
  assert.equal(addDays("2026-12-26", 7), "2027-01-02");
});

test("slugify and whatsappLink", () => {
  assert.equal(slugify("BrightSmile Dental!"), "brightsmile-dental");
  assert.equal(
    whatsappLink("+880 1700-000001", "Hi Arif"),
    "https://wa.me/8801700000001?text=Hi%20Arif",
  );
  assert.equal(whatsappLink("123", "hi"), null);
});

test("plan brand limits and default sequence shape", () => {
  assert.equal(PLANS.free.brandLimit, 1);
  assert.equal(PLANS.starter.brandLimit, 3);
  assert.equal(PLANS.growth.brandLimit, 10);
  assert.equal(PLANS.agency.brandLimit, Infinity);
  assert.deepEqual(DEFAULT_RULES.map((r) => r.offset_days), [0, 1, 3, 7]);
  assert.ok(DEFAULT_RULES.every((r) => r.body.includes("{{booking_link}}")));
});

test("formatDateTime shows the lead capture time in Asia/Dhaka", () => {
  assert.equal(
    formatDateTime("2026-12-31T06:34:00.000Z"),
    "Thu, 31 Dec 2026, 12:34 pm",
  );
});
