"use client";

import { useState } from "react";
import Link from "next/link";

const BUDGETS = ["Under $500", "$500 – $2,000", "$2,000 – $10,000", "$10,000+", "Not sure yet"];
const TIMELINES = ["As soon as possible", "Within 1 month", "Within 3 months", "Just researching"];

// Guided qualification flow: service → budget → timeline → name → contact →
// message. Free-text questions can be asked at any point and are answered
// from the brand's FAQ knowledge base (or the brand's own AI key).
export default function ChatWidget({ brand, services }) {
  const accent = brand.accent || "#b08d57";
  const [log, setLog] = useState([
    { from: "bot", text: brand.welcome_message },
    { from: "bot", text: "What do you need help with? Pick a service, or ask me a question below." },
  ]);
  const [step, setStep] = useState("service");
  const [answers, setAnswers] = useState({});
  const [input, setInput] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);

  function push(from, text) {
    setLog((prev) => [...prev, { from, text }]);
  }

  function chooseService(service) {
    push("visitor", service);
    setAnswers((a) => ({ ...a, service }));
    push("bot", "Great choice. What budget range are you thinking?");
    setStep("budget");
  }

  function chooseBudget(budget) {
    push("visitor", budget);
    setAnswers((a) => ({ ...a, budget }));
    push("bot", "And when would you like to get started?");
    setStep("timeline");
  }

  function chooseTimeline(timeline) {
    push("visitor", timeline);
    setAnswers((a) => ({ ...a, timeline }));
    push("bot", "Perfect. What is your name, and how can we reach you?");
    setStep("contact");
  }

  async function askQuestion(e) {
    e.preventDefault();
    const question = input.trim();
    if (!question || busy) return;
    setInput("");
    push("visitor", question);
    setBusy(true);
    try {
      const res = await fetch("/api/public/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: brand.slug, question }),
      });
      const data = await res.json();
      push("bot", data.answer || data.error || "Sorry, I could not answer that just now.");
    } catch {
      push("bot", "Sorry, something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submitLead(e) {
    e.preventDefault();
    if (busy) return;
    setError("");
    if (!name.trim()) return setError("Please enter your name.");
    if (phone.replace(/\D/g, "").length < 7 && !email.trim()) {
      return setError("Please provide a phone number or an email so we can contact you.");
    }
    setBusy(true);
    const conversation = [
      ...log,
      { from: "visitor", text: `Name: ${name}` },
      ...(message.trim() ? [{ from: "visitor", text: message.trim() }] : []),
    ];
    try {
      const res = await fetch("/api/public/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: brand.slug,
          service: answers.service || "General enquiry",
          budget: answers.budget || "Not sure yet",
          timeline: answers.timeline || "Just researching",
          name: name.trim(),
          phone: phone.trim(),
          email: email.trim(),
          message: message.trim(),
          conversation,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Something went wrong. Please try again.");
        return;
      }
      push("bot", data.message);
      setDone(data);
      setStep("done");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="chat-log">
        {log.map((m, i) => (
          <div
            key={i}
            className={`bubble ${m.from}`}
            style={m.from === "visitor" ? { background: accent } : undefined}
          >
            {m.text}
          </div>
        ))}
        {busy ? <div className="bubble bot">Typing…</div> : null}
      </div>

      {step === "service" ? (
        <div className="chat-options">
          {services.map((s) => (
            <button key={s.id} type="button" onClick={() => chooseService(s.name)}>
              {s.name}
              {s.price_hint ? ` · ${s.price_hint}` : ""}
            </button>
          ))}
          <button type="button" onClick={() => chooseService("Something else")}>
            Something else
          </button>
        </div>
      ) : null}

      {step === "budget" ? (
        <div className="chat-options">
          {BUDGETS.map((b) => (
            <button key={b} type="button" onClick={() => chooseBudget(b)}>
              {b}
            </button>
          ))}
        </div>
      ) : null}

      {step === "timeline" ? (
        <div className="chat-options">
          {TIMELINES.map((t) => (
            <button key={t} type="button" onClick={() => chooseTimeline(t)}>
              {t}
            </button>
          ))}
        </div>
      ) : null}

      {step === "contact" ? (
        <form onSubmit={submitLead} className="card" style={{ marginBottom: "1rem" }}>
          {error ? <div className="error-box">{error}</div> : null}
          <div className="field">
            <label htmlFor="lead-name">Your name *</label>
            <input id="lead-name" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="lead-phone">Phone / WhatsApp</label>
              <input
                id="lead-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+8801XXXXXXXXX"
              />
            </div>
            <div className="field">
              <label htmlFor="lead-email">Email</label>
              <input
                id="lead-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor="lead-message">Anything else we should know? (optional)</label>
            <textarea
              id="lead-message"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              style={{ minHeight: 60 }}
            />
          </div>
          <button
            className="btn"
            type="submit"
            disabled={busy}
            style={{ width: "100%", background: accent, borderColor: accent }}
          >
            {busy ? "Sending…" : `Send to ${brand.name}`}
          </button>
        </form>
      ) : null}

      {step === "done" && done ? (
        <div className="card" style={{ textAlign: "center" }}>
          <p>
            <strong>You are in!</strong> {brand.name} will contact you shortly.
          </p>
          <Link
            href={done.bookingPath}
            className="btn"
            style={{ background: accent, borderColor: accent }}
          >
            Book an appointment now
          </Link>
        </div>
      ) : null}

      {step !== "done" ? (
        <form onSubmit={askQuestion} className="chat-input-row">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask ${brand.name} a question…`}
            aria-label="Ask a question"
          />
          <button className="btn secondary" type="submit" disabled={busy}>
            Ask
          </button>
        </form>
      ) : null}
    </div>
  );
}
