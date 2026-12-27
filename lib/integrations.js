import { query } from "./db.js";
import { decryptSecret } from "./secret.js";
import { matchFaq } from "./domain.js";

/**
 * Answer a visitor question for a brand.
 * 1) If the brand saved its OWN OpenAI-compatible API key (BYOK, encrypted),
 *    ask that model with the brand's FAQs/services as context. The usage
 *    cost is billed to the brand's own account.
 * 2) Otherwise — or if the AI call fails — fall back to keyword FAQ matching.
 * Returns { answer, source: "ai" | "faq" | "fallback" }.
 */
export async function answerQuestion(brand, question) {
  const [faqs, services] = await Promise.all([
    query("SELECT question, answer, keywords FROM faqs WHERE brand_id=$1 ORDER BY sort_order", [brand.id]),
    query("SELECT name, description, price_hint FROM services WHERE brand_id=$1 AND active=TRUE ORDER BY sort_order", [brand.id]),
  ]);

  const [secretRow] = await query(
    "SELECT ai_api_key_enc, ai_base_url, ai_model FROM brands WHERE id=$1",
    [brand.id],
  );
  const apiKey = secretRow?.ai_api_key_enc ? decryptSecret(secretRow.ai_api_key_enc) : null;

  if (apiKey) {
    try {
      const base = (secretRow.ai_base_url || "https://api.openai.com/v1").replace(/\/$/, "");
      const model = secretRow.ai_model || "gpt-4o-mini";
      const context = [
        `You are the friendly assistant for ${brand.name}. Answer briefly and helpfully using only the information below. If you do not know, say so and suggest booking or leaving contact details.`,
        "Services:",
        ...services.map((s) => `- ${s.name}: ${s.description} ${s.price_hint}`),
        "FAQs:",
        ...faqs.map((f) => `Q: ${f.question}\nA: ${f.answer}`),
      ].join("\n");
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: context },
            { role: "user", content: String(question).slice(0, 1000) },
          ],
          max_tokens: 300,
        }),
      });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        const answer = data?.choices?.[0]?.message?.content?.trim();
        if (answer) return { answer, source: "ai" };
      }
    } catch {
      // fall through to rule-based answer
    }
  }

  const matched = matchFaq(question, faqs);
  if (matched) return { answer: matched.faq.answer, source: "faq" };
  return {
    answer:
      `Thanks for asking! I could not find an exact answer for that. ` +
      `Leave your details in the chat and the ${brand.name} team will get back to you, ` +
      `or book a slot and ask in person.`,
    source: "fallback",
  };
}

/**
 * Twilio bridge call (brand's own Twilio account): rings the agent number
 * first, then connects the lead. Returns { ok, detail } — never claims a
 * call happened when Twilio is not configured or the API rejects it.
 * This is a human bridge call, NOT an AI voice agent (phase 2).
 */
export async function twilioBridgeCall(brand, lead) {
  const [row] = await query(
    "SELECT twilio_sid_enc, twilio_token_enc, twilio_from, agent_phone FROM brands WHERE id=$1",
    [brand.id],
  );
  const sid = row?.twilio_sid_enc ? decryptSecret(row.twilio_sid_enc) : null;
  const token = row?.twilio_token_enc ? decryptSecret(row.twilio_token_enc) : null;
  if (!sid || !token || !row.twilio_from || !row.agent_phone) {
    return { ok: false, detail: "Twilio is not configured for this brand. Add your Twilio SID, token, from-number and agent phone in Settings." };
  }
  if (!lead.phone) return { ok: false, detail: "This lead has no phone number." };

  const twiml = `<Response><Say>Connecting you to ${escapeXml(lead.name || "your lead")} from ConvertLoop.</Say><Dial>${escapeXml(lead.phone)}</Dial></Response>`;
  try {
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Calls.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          From: row.twilio_from,
          To: row.agent_phone,
          Twiml: twiml,
        }),
      },
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, detail: `Twilio rejected the call (${res.status}): ${data.message || "unknown error"}` };
    }
    return { ok: true, detail: `Twilio call started (SID ${data.sid || "unknown"}). Your agent phone will ring first.` };
  } catch (err) {
    return { ok: false, detail: `Twilio call failed: ${err.message}` };
  }
}

function escapeXml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
