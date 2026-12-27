import Link from "next/link";
import { requireUser, getCurrentBrand } from "@/lib/auth";
import { PLANS } from "@/lib/domain";
import { appBaseUrl, chatLink, bookingLink } from "@/lib/automation";
import { emailConfigured } from "@/lib/email";
import { appSecretConfigured } from "@/lib/secret";
import CopyButton from "./CopyButton";
import {
  updateAccountAction,
  updateBrandAction,
  regenerateWidgetKeyAction,
  saveAiKeyAction,
  removeAiKeyAction,
  saveTwilioAction,
  removeTwilioAction,
  requestUpgradeAction,
} from "@/app/actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings — ConvertLoop" };

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default async function SettingsPage({ searchParams }) {
  const user = await requireUser();
  const params = await searchParams;
  const { brand } = await getCurrentBrand(user);
  const base = appBaseUrl() || "https://your-convertloop-domain.example";

  const embedSnippet = brand
    ? `<script src="${base}/widget.js" data-brand="${brand.slug}" data-key="${brand.widget_key}" async></script>`
    : "";
  const iframeSnippet = brand
    ? `<iframe src="${base}/chat/${brand.slug}?embed=1" style="width:380px;height:560px;border:0;border-radius:14px" title="Chat with ${brand.name}"></iframe>`
    : "";

  return (
    <>
      <div className="page-head">
        <h1>Settings</h1>
      </div>
      {params?.notice ? <div className="notice">{params.notice}</div> : null}
      {params?.error ? <div className="error-box">{params.error}</div> : null}

      <div className="card" style={{ marginBottom: "1rem" }}>
        <h3>Plan</h3>
        <p>
          You are on the <strong>{PLANS[user.plan]?.label}</strong> plan
          (${PLANS[user.plan]?.price}/month,{" "}
          {PLANS[user.plan]?.brandLimit === Infinity
            ? "unlimited brands"
            : `${PLANS[user.plan]?.brandLimit} brand(s)`}
          ).
        </p>
        <p className="muted small">
          Billing is arranged manually — request an upgrade and we will contact
          you. No card is taken on this site.
        </p>
        <div className="actions-row">
          {Object.entries(PLANS)
            .filter(([key]) => key !== "free" && key !== user.plan)
            .map(([key, plan]) => (
              <form key={key} action={requestUpgradeAction}>
                <input type="hidden" name="plan" value={key} />
                <button className="btn secondary small-btn" type="submit">
                  Request {plan.label} — ${plan.price}/mo
                </button>
              </form>
            ))}
        </div>
      </div>

      <div className="card" style={{ marginBottom: "1rem" }}>
        <h3>Account</h3>
        <form action={updateAccountAction}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="name">Your name</label>
              <input id="name" name="name" defaultValue={user.name} />
            </div>
            <div className="field">
              <label htmlFor="agency_name">Agency / company name</label>
              <input id="agency_name" name="agency_name" defaultValue={user.agency_name} />
            </div>
          </div>
          <p className="muted small">Account email: {user.email}</p>
          <button className="btn" type="submit">Save account</button>
        </form>
      </div>

      {!brand ? (
        <div className="card">
          <p className="muted">Create a brand to configure branding and the widget.</p>
          <Link href="/brands" className="btn">Create a brand</Link>
        </div>
      ) : (
        <>
          <div className="card" style={{ marginBottom: "1rem" }}>
            <h3>Brand: {brand.name}</h3>
            <form action={updateBrandAction}>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="brand-name">Brand name</label>
                  <input id="brand-name" name="name" required defaultValue={brand.name} />
                </div>
                <div className="field">
                  <label htmlFor="brand-slug">URL slug</label>
                  <input id="brand-slug" name="slug" required defaultValue={brand.slug} />
                </div>
                <div className="field">
                  <label htmlFor="accent">Accent colour</label>
                  <input id="accent" name="accent" type="color" defaultValue={brand.accent} style={{ height: 42, padding: 4 }} />
                </div>
                <div className="field">
                  <label htmlFor="slot_minutes">Appointment slot length</label>
                  <select id="slot_minutes" name="slot_minutes" defaultValue={brand.slot_minutes}>
                    {[15, 30, 45, 60, 90, 120].map((m) => (
                      <option key={m} value={m}>{m} minutes</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="open_hour">Opens at (hour, 24h)</label>
                  <input id="open_hour" name="open_hour" type="number" min="0" max="23" defaultValue={brand.open_hour} />
                </div>
                <div className="field">
                  <label htmlFor="close_hour">Closes at (hour, 24h)</label>
                  <input id="close_hour" name="close_hour" type="number" min="1" max="24" defaultValue={brand.close_hour} />
                </div>
              </div>
              <div className="field">
                <label>Working days</label>
                <div style={{ display: "flex", gap: "0.9rem", flexWrap: "wrap" }}>
                  {DAY_LABELS.map((label, day) => (
                    <span className="checkbox-row" key={day}>
                      <input
                        id={`day-${day}`} name="work_days" type="checkbox" value={day}
                        defaultChecked={brand.work_days.split(",").map(Number).includes(day)}
                      />
                      <label htmlFor={`day-${day}`}>{label}</label>
                    </span>
                  ))}
                </div>
              </div>
              <div className="field">
                <label htmlFor="welcome_message">Chat welcome message</label>
                <textarea id="welcome_message" name="welcome_message" defaultValue={brand.welcome_message} style={{ minHeight: 60 }} />
              </div>
              <button className="btn" type="submit">Save brand settings</button>
            </form>
          </div>

          <div className="card" style={{ marginBottom: "1rem" }}>
            <h3>Chat widget &amp; links</h3>
            <p className="muted">
              Paste this script into any website to add the floating chat button
              for {brand.name}:
            </p>
            <code className="snippet">{embedSnippet}</code>
            <CopyButton text={embedSnippet} label="Copy embed snippet" />
            <p className="muted" style={{ marginTop: "1.25rem" }}>
              Or embed the chat directly with an iframe:
            </p>
            <code className="snippet">{iframeSnippet}</code>
            <CopyButton text={iframeSnippet} label="Copy iframe snippet" />
            <ul className="activity-list" style={{ marginTop: "1.25rem" }}>
              <li>
                Chat link: <Link href={`/chat/${brand.slug}`}>{chatLink(brand.slug)}</Link>
              </li>
              <li>
                Booking link: <Link href={`/book/${brand.slug}`}>{bookingLink(brand.slug)}</Link>
              </li>
              <li>
                Widget key: <code>{brand.widget_key}</code>
                <form action={regenerateWidgetKeyAction} style={{ display: "inline", marginLeft: 10 }}>
                  <button className="btn secondary small-btn" type="submit">Regenerate key</button>
                </form>
              </li>
            </ul>
            {!appBaseUrl() ? (
              <p className="muted small">
                Set APP_URL in production so snippets and follow-up messages
                contain your real domain.
              </p>
            ) : null}
          </div>

          <div className="card" style={{ marginBottom: "1rem" }}>
            <h3>AI answering (bring your own key)</h3>
            <p className="muted">
              Status:{" "}
              <strong>{brand.ai_configured ? "Configured" : "Not configured"}</strong>
              {brand.ai_configured
                ? " — free-text chat questions are answered by your AI key using your FAQs as context."
                : " — chat answers from your FAQ knowledge base by keyword matching."}
            </p>
            <p className="muted small">
              Your key is stored AES-256-GCM encrypted, never shown again, and
              AI usage is billed to your own provider account.
              {!appSecretConfigured()
                ? " Note: APP_SECRET is not set on the server yet, so keys cannot be saved until it is (see DEPLOY.md)."
                : ""}
            </p>
            <form action={saveAiKeyAction}>
              <div className="field">
                <label htmlFor="ai_api_key">
                  OpenAI-compatible API key {brand.ai_configured ? "(leave blank to keep current)" : ""}
                </label>
                <input id="ai_api_key" name="ai_api_key" type="password" autoComplete="off" placeholder="sk-..." />
              </div>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="ai_base_url">API base URL (optional)</label>
                  <input id="ai_base_url" name="ai_base_url" defaultValue={brand.ai_base_url} placeholder="https://api.openai.com/v1" />
                </div>
                <div className="field">
                  <label htmlFor="ai_model">Model (optional)</label>
                  <input id="ai_model" name="ai_model" defaultValue={brand.ai_model} placeholder="gpt-4o-mini" />
                </div>
              </div>
              <button className="btn" type="submit">Save AI settings</button>
            </form>
            {brand.ai_configured ? (
              <form action={removeAiKeyAction} style={{ marginTop: "0.75rem" }}>
                <button className="btn danger small-btn" type="submit">Remove AI key</button>
              </form>
            ) : null}
          </div>

          <div className="card" style={{ marginBottom: "1rem" }}>
            <h3>Calling (Twilio bridge)</h3>
            <p className="muted">
              Status:{" "}
              <strong>{brand.twilio_configured ? "Configured" : "Not configured"}</strong>
              {" — "}click-to-call and manual call logs always work. With your
              own Twilio account connected, “Call via Twilio bridge” on a lead
              rings your agent phone first, then the lead. AI voice calling is
              phase 2 (needs paid Twilio + voice AI).
            </p>
            <form action={saveTwilioAction}>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="twilio_sid">
                    Twilio Account SID {brand.twilio_configured ? "(blank = keep)" : ""}
                  </label>
                  <input id="twilio_sid" name="twilio_sid" autoComplete="off" placeholder="AC..." />
                </div>
                <div className="field">
                  <label htmlFor="twilio_token">
                    Twilio Auth Token {brand.twilio_configured ? "(blank = keep)" : ""}
                  </label>
                  <input id="twilio_token" name="twilio_token" type="password" autoComplete="off" />
                </div>
                <div className="field">
                  <label htmlFor="twilio_from">Twilio from-number</label>
                  <input id="twilio_from" name="twilio_from" defaultValue={brand.twilio_from} placeholder="+1..." />
                </div>
                <div className="field">
                  <label htmlFor="agent_phone">Your agent phone (rings first)</label>
                  <input id="agent_phone" name="agent_phone" defaultValue={brand.agent_phone} placeholder="+8801..." />
                </div>
              </div>
              <button className="btn" type="submit">Save calling settings</button>
            </form>
            {brand.twilio_configured ? (
              <form action={removeTwilioAction} style={{ marginTop: "0.75rem" }}>
                <button className="btn danger small-btn" type="submit">Remove Twilio credentials</button>
              </form>
            ) : null}
          </div>

          <div className="card">
            <h3>Delivery status</h3>
            <ul className="activity-list">
              <li>
                Email follow-ups:{" "}
                <strong>
                  {emailConfigured()
                    ? "Connected (Resend) — sends automatically"
                    : "Not connected — queued honestly in the Outbox"}
                </strong>
              </li>
              <li>WhatsApp: <strong>ready-to-send tasks</strong> (you tap send)</li>
              <li>Daily automation: <strong>09:00 Asia/Dhaka</strong> via cron</li>
            </ul>
          </div>
        </>
      )}
    </>
  );
}
