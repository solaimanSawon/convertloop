# ConvertLoop

AI lead capture, appointment booking and follow-up automation for agencies
and local businesses — clinics, coaching centres, home services, freelancers
selling to clients. Niche-neutral and white-label: one account manages many
brands, each with its own chat widget, booking page, CRM pipeline and
follow-up sequence.

**Live link:** _add after deploy (see DEPLOY.md)_

## Demo account

- Email: `demo@convertloop.app`
- Password: `Demo@1234`

The demo agency has two fictional brands — **BrightSmile Dental** and
**HomeFix Services** — with services, FAQs, scored leads in mixed pipeline
states, appointments and follow-up history. Try the public chat at
`/chat/brightsmile-dental` and booking at `/book/brightsmile-dental`.
Disable seeding in production with `SEED_DEMO=false`.

## Features

- **Landing page** — hero, features, how-it-works, pricing
  (Free / $39 / $89 / $179, 7-day trial wording), FAQ. No invented
  testimonials or customer claims.
- **Accounts & plans** — register/login/logout (scrypt passwords, hashed
  session tokens, httpOnly cookies, login rate limiting). Plan field
  (free/starter/growth/agency) enforces brand limits 1/3/10/unlimited.
  Upgrades are a request action — no fake checkout, no payment gateway.
- **White-label brands** — each brand has name, slug, regenerable widget key,
  accent colour, welcome message, services/offers, FAQ knowledge base,
  working hours, leads, appointments, follow-up rules and outbox. Every
  query is ownership-scoped; cross-user access is impossible. Brand switcher
  in the sidebar.
- **Embeddable chat widget** — hosted page `/chat/[slug]`, floating-button
  script embed (`/widget.js`) and iframe snippet, both with copy buttons in
  Settings. Guided qualification: service → budget → timeline → name →
  phone/email → message. Free-text questions are answered from the brand's
  FAQs by keyword match. Completion creates a Lead with a computed score
  (budget + timeline + contact completeness + service match), stores the full
  conversation, and triggers the instant follow-up. Public endpoints are
  rate-limited and validated.
- **Bring-your-own AI (optional)** — a brand may save its own
  OpenAI-compatible API key, stored AES-256-GCM encrypted with `APP_SECRET`
  and never returned to the client. If present, free-text questions are
  answered by that model using the brand's FAQs as context; AI usage cost is
  billed to the brand's own account. If absent or the call fails, the
  rule-based flow still works.
- **Leads CRM** — pipeline (new/contacted/qualified/appointment/booked/lost),
  search + status/score filters, lead detail with conversation, score
  breakdown, notes, status change, assignee, manual add, delete.
- **Services & FAQ CRUD** per brand.
- **Appointment booking** — public `/book/[slug]` with brand branding and
  real available slots from working hours (next 7 days). A partial unique
  index makes double-booking the same slot impossible. Booking creates or
  links a lead by phone/email. Dashboard list with confirm/cancel/complete.
- **Follow-up automation** — default sequence instant / +1d / +3d / +7d,
  editable templates (`{{lead_name}}`, `{{brand_name}}`, `{{service}}`,
  `{{booking_link}}`), email/WhatsApp channels. Idempotent engine (unique
  constraint; running twice creates zero duplicates), stops for booked/lost
  leads, daily cron 09:00 Asia/Dhaka plus "Run automation now". Email sends
  via Resend only when configured; otherwise follow-ups wait in the Outbox
  labelled "queued — email provider not configured" — never reported as
  sent. WhatsApp steps are ready-to-send `wa.me` task links.
- **Calling (honest scope)** — click-to-call `tel:` links and manual call
  logs on every lead. If a brand saves its own Twilio SID/token/from-number
  (encrypted like the AI key), "Call via Twilio bridge" rings the agent
  number first, then connects the lead, and logs the real result. There is
  **no AI voice agent** — that is phase 2 and needs paid Twilio + a voice
  AI provider.
- **Analytics dashboard per brand** — leads this week/total, qualified,
  upcoming appointments, conversion %, pipeline counts, recent leads,
  automation queue summary, recent activity.
- **Settings** — account, brand branding and working hours, widget embed
  snippets, chat/booking links, AI/Twilio credential forms (write-only;
  only "configured / not configured" is shown), plan display and upgrade
  requests.
- **Health & cron endpoints** — `GET /api/health`,
  `GET /api/cron/automation` (Bearer `CRON_SECRET`), `vercel.json` daily
  cron 03:00 UTC.

## Stack

- Next.js (App Router) + React, plain JavaScript (ESM), plain CSS
- PostgreSQL via `pg` in production (Neon free tier)
- Embedded PGlite locally — the exact same SQL, no local Postgres install
- Zod validation, Node `crypto` scrypt hashing, AES-256-GCM secret storage
- Resend HTTP API for email (plain `fetch`, no SDK); Twilio REST for bridge
  calls (brand's own account)
- "Today" and booking slots computed in Asia/Dhaka

## Data persistence — read this

- **Production:** set `DATABASE_URL` to PostgreSQL (Neon). Data persists
  across deploys and restarts.
- **Local:** with no `DATABASE_URL`, an embedded PGlite database in `.data/`
  is used. It persists between local runs; delete `.data/` to reset (the
  demo re-seeds).
- **Safety:** in production without `DATABASE_URL` the app **refuses to
  start** with a clear setup error instead of silently using ephemeral
  storage. `ALLOW_LOCAL_DB=1` overrides for local verification only — never
  set it on Vercel.

## Run locally

```bash
npm install
npm run dev
# open http://localhost:3000 — log in with the demo account above
```

Production build locally:

```bash
npm run build
ALLOW_LOCAL_DB=1 APP_SECRET=dev-secret CRON_SECRET=dev-secret APP_URL=http://localhost:3000 npm start
```

## Tests

```bash
npm test
```

Unit tests (Node's built-in runner) cover lead scoring, template rendering,
follow-up due/idempotency decisions, slot generation and no-double-book
logic, FAQ keyword matching, Dhaka dates, slug/WhatsApp helpers and plan
limits: **21/21 passing**.

## Configuration

See `.env.example` for every variable, and `DEPLOY.md` for the step-by-step
Neon + Vercel + Resend deployment (all free tiers), custom-domain notes and
the phase-2 AI voice plan.

## Honest limitations

- Automatic email needs a Resend API key and verified sender domain; until
  then follow-ups queue in the Outbox.
- WhatsApp is ready-to-send links (one tap by you), not auto-send — true
  WhatsApp automation needs the paid WhatsApp Business API.
- AI chat answers need the brand's own API key (their cost); without it,
  answers come from FAQ keyword matching.
- AI voice calling does not exist yet (phase 2: paid Twilio + voice AI).
  Current calling is click-to-call, manual logs, and optional Twilio bridge
  calls on the brand's own account.
- Billing is not wired; plan upgrades are requested in-app and arranged
  manually.
