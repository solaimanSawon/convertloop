// Email sending via the Resend HTTP API (plain fetch, no SDK).
// If RESEND_API_KEY / EMAIL_FROM are not configured, we return an honest
// "queued" result — the reminder lands in the Outbox and is never reported
// as sent. Configure the provider, then use "Retry queued emails".

export function emailConfigured() {
  return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}

function escapeHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Returns { status: "sent" } | { status: "queued", error } | { status: "failed", error }
 */
export async function sendEmail({ to, subject, body }) {
  if (!emailConfigured()) {
    return { status: "queued", error: "Email provider not configured" };
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM,
        to: [to],
        subject,
        text: body,
        html: body
          .split(/\n{2,}/)
          .map((p) => `<p>${escapeHtml(p).replaceAll("\n", "<br>")}</p>`)
          .join(""),
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return { status: "failed", error: `Resend error ${res.status}: ${detail.slice(0, 200)}` };
    }
    return { status: "sent" };
  } catch (err) {
    return { status: "failed", error: `Email send failed: ${err.message}` };
  }
}
