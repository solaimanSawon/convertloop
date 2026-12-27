# Deploying ConvertLoop (Neon + Vercel + Resend — all free tiers)

Follow these steps in order. Roughly 15–20 minutes. You need GitHub, Neon
and Vercel accounts, and optionally Resend for email.

## Step 1 — Push the code to GitHub

1. Create a repository on GitHub, e.g. `convertloop`.
2. From this project folder:

   ```bash
   git init
   git add .
   git commit -m "Initial ConvertLoop production release"
   git branch -M main
   git remote add origin https://github.com/<your-username>/convertloop.git
   git push -u origin main
   ```

   `.gitignore` already excludes `node_modules/`, `.next/`, `.data/` and env files.

## Step 2 — Create the production database (Neon)

1. Go to https://neon.tech and sign up (GitHub login works).
2. Create a project named `convertloop` (Singapore region is a good choice
   from Bangladesh).
3. Copy the **connection string** — this is your `DATABASE_URL`:

   ```
   postgresql://user:password@ep-xxxx.aws.neon.tech/neondb?sslmode=require
   ```

   The app creates its own tables on first start; no SQL to run by hand.

## Step 3 — Generate your secrets

```bash
openssl rand -hex 32   # use one output for APP_SECRET
openssl rand -hex 32   # use a different output for CRON_SECRET
```

`APP_SECRET` encrypts brand-owned AI/Twilio keys. Keep it stable: changing
it later makes previously saved keys undecryptable (brands re-enter them).

## Step 4 — Deploy on Vercel

1. Go to https://vercel.com, sign up with GitHub.
2. **Add New → Project**, import the `convertloop` repository. Framework
   preset **Next.js** is auto-detected; leave build settings default.
3. Before deploying, open **Environment Variables** and add:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | Neon connection string from Step 2 |
   | `APP_SECRET` | first secret from Step 3 |
   | `CRON_SECRET` | second secret from Step 3 |
   | `APP_URL` | your Vercel URL, e.g. `https://convertloop.vercel.app` (set after first deploy if needed, then redeploy) |
   | `SEED_DEMO` | `true` for the first deploy so the demo brands exist; `false` later if you don't want the demo account in production |

4. Click **Deploy**. When it finishes, open the URL: you should see the
   landing page. Log in with `demo@convertloop.app` / `Demo@1234`, open the
   demo chat at `/chat/brightsmile-dental`, and check
   `https://<your-app>.vercel.app/api/health` returns
   `{"ok":true,...,"database":"connected"}`.

> If you see a setup error about `DATABASE_URL`, the variable is missing or
> misspelled. That refusal is intentional — the app will not run production
> on ephemeral storage that would lose leads.

## Step 5 — Custom domain (optional)

1. Buy a domain from any registrar, then in Vercel: project →
   **Settings → Domains → Add**, and follow the DNS instructions shown
   (usually one CNAME or A record at your registrar).
2. After the domain is verified, update `APP_URL` to
   `https://yourdomain.com` and redeploy, so widget snippets and follow-up
   booking links use the real domain.
3. Brands embed the widget with the snippet from **Settings** — it already
   contains the correct domain once `APP_URL` is set.

## Step 6 — Verify the daily automation cron

`vercel.json` schedules `GET /api/cron/automation` daily at 03:00 UTC =
**09:00 Asia/Dhaka**. Vercel sends `Authorization: Bearer <CRON_SECRET>`
automatically when `CRON_SECRET` is set. Check **Settings → Cron Jobs** in
Vercel, or trigger manually:

```bash
curl -H "Authorization: Bearer <your CRON_SECRET>" https://<your-app>.vercel.app/api/cron/automation
```

Running it twice is safe — the second run creates 0 new follow-ups.

## Step 7 — Connect email sending (Resend, optional but recommended)

Without this, everything works but email follow-ups wait in the Outbox as
"queued — email provider not configured".

1. Sign up at https://resend.com.
2. **Domains → Add Domain**, add the DNS records Resend shows, wait for
   "Verified".
3. **API Keys → Create API Key**, copy it.
4. In Vercel environment variables add `RESEND_API_KEY` and
   `EMAIL_FROM` (e.g. `ConvertLoop <reminders@yourdomain.com>`), then redeploy.
5. In the app, open **Automation → Retry queued emails** to flush the Outbox.

## Step 8 — Brand-level integrations (per brand, in Settings)

- **AI answering:** each brand can paste its own OpenAI-compatible API key.
  It is stored encrypted, never displayed again, and usage is billed to
  that brand's provider account. Without a key, chat answers come from the
  FAQ knowledge base.
- **Twilio bridge calling:** each brand can add its own Twilio SID/token/
  from-number and agent phone. "Call via Twilio bridge" on a lead then
  rings the agent first and connects the lead. Twilio charges apply to the
  brand's own account.

## Phase 2 — AI voice calling (not in this release)

A true AI voice agent (the system calling leads and talking to them) is
deliberately **not** included yet. It needs:

- a paid Twilio account with a voice-capable number,
- a voice AI provider (e.g. a speech-to-text + LLM + text-to-speech stack),
- call recording/consent handling per country rules,
- per-minute budget controls per brand.

The current release covers click-to-call, manual call logs and Twilio
bridge calls, which is the honest, working subset. Plan phase 2 as its own
project with its own budget.

## Production checklist

- [ ] Registered your own account; first brand created automatically.
- [ ] Brand services, FAQs, working hours and accent set up.
- [ ] Chat widget embedded on a test page, or chat link shared.
- [ ] Test lead captured through chat; instant follow-up seen in Outbox.
- [ ] Test booking made; same slot no longer offered.
- [ ] `APP_URL` matches the real domain; embed snippet copied from Settings.
- [ ] Cron job visible in Vercel; manual trigger returns counts.
- [ ] Demo account decision made (`SEED_DEMO=false` + redeploy to stop
      re-seeding; delete the demo user in Neon to remove existing data).

## Costs

Neon free tier, Vercel Hobby and Resend free tier cover early use at ৳0.
Brands pay only for their own optional AI/Twilio usage.
