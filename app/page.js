import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { PLANS } from "@/lib/domain";

export const dynamic = "force-dynamic";

const FEATURES = [
  ["Chat widget that qualifies leads", "A guided chat on any website asks what visitors need, their budget and timeline — then scores the lead so you know who to call first."],
  ["Answers questions instantly", "Your services and FAQs power instant answers. Bring your own AI API key and free-text questions get AI answers in your brand's voice."],
  ["Appointment booking built in", "Visitors pick a real available slot from your working hours. No double-booking, no back-and-forth messages."],
  ["Follow-up that never forgets", "Instant response, then day 1, 3 and 7 follow-ups by email and WhatsApp — automatically, and it stops the moment a lead books."],
  ["White-label brands", "Run many client brands from one account. Each brand has its own widget, booking page, colours, services and pipeline."],
  ["A CRM pipeline that makes sense", "New → contacted → qualified → appointment → booked. Every lead carries its full conversation and score breakdown."],
];

const FEATURE_ICONS = [
  <svg key="chat" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>,
  <svg key="zap" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>,
  <svg key="cal" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>,
  <svg key="bell" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" /></svg>,
  <svg key="layers" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2" /><polyline points="2 17 12 22 22 17" /><polyline points="2 12 12 17 22 12" /></svg>,
  <svg key="trend" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18" /><polyline points="17 6 23 6 23 12" /></svg>,
];

const FAQS = [
  ["Do I need a website to use ConvertLoop?", "No. Every brand gets a hosted chat page and booking page you can share anywhere — Facebook, WhatsApp, Google profile. If you do have a website, paste one script tag to embed the chat widget."],
  ["How does the AI answering work?", "Out of the box, the chat answers from your FAQ knowledge base by keyword matching — free. If you add your own OpenAI-compatible API key in Settings, free-text questions are answered by that AI using your FAQs as context. AI usage is billed to your own key, and the guided flow keeps working even without it."],
  ["Does it send WhatsApp messages automatically?", "Follow-ups prepare ready-to-send WhatsApp messages — you tap once and it opens the chat with the text filled in. Fully automatic WhatsApp sending needs the paid WhatsApp Business API, which is on the roadmap."],
  ["Can it call leads for me?", "You can click-to-call any lead, log calls, and — with your own Twilio account connected — start a bridge call that rings you first, then the lead. A fully AI voice agent is planned as phase 2."],
  ["What happens after the 7-day trial?", "Paid plans are arranged manually for now: request an upgrade inside the app and we will contact you. No card is taken on this site, and the Free plan stays free."],
];

export default async function LandingPage() {
  const user = await getCurrentUser();
  return (
    <>
      <header className="topbar">
        <Link href="/" className="logo">
          Convert<span>Loop</span>
        </Link>
        <nav>
          <a href="#features">Features</a>
          <a href="#how">How it works</a>
          <a href="#pricing">Pricing</a>
          <a href="#faq">FAQ</a>
          {user ? (
            <Link href="/dashboard" className="btn small-btn">
              Open dashboard
            </Link>
          ) : (
            <>
              <Link href="/login">Log in</Link>
              <Link href="/register" className="btn small-btn">
                Start free
              </Link>
            </>
          )}
        </nav>
      </header>

      <section className="hero">
        <div className="hero-eyebrow">Lead capture · Booking · Follow-up</div>
        <h1>
          Turn website visitors into{" "}
          <span className="accent-text">booked appointments</span> — automatically.
        </h1>
        <p className="lead">
          ConvertLoop is the lead-capture and follow-up system for agencies and
          local businesses: a smart chat widget qualifies every visitor, books
          them into your calendar, and follows up by email and WhatsApp until
          they convert. For clinics, coaching, home services, agencies — any
          business that runs on enquiries.
        </p>
        <div className="hero-actions">
          <Link href="/register" className="btn">
            Start free — no card required
          </Link>
          <Link href="/chat/brightsmile-dental" className="btn secondary">
            Try a live demo chat
          </Link>
        </div>
        <p className="demo-note">
          Demo dashboard login: <code>demo@convertloop.app</code> / <code>Demo@1234</code>
        </p>
      </section>

      <section className="section" id="features">
        <h2>Everything between “hello” and “booked”</h2>
        <p className="sub">
          One system for capture, qualification, booking and follow-up — for
          every brand you manage.
        </p>
        <div className="cards">
          {FEATURES.map(([title, text], i) => (
            <div className="card" key={title}>
              <div className="feature-icon">{FEATURE_ICONS[i]}</div>
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="section" id="how">
        <h2>How it works</h2>
        <p className="sub">Live in an afternoon, not a sprint.</p>
        <div className="cards">
          <div className="card">
            <div className="step-num">1</div>
            <h3>Create your brand</h3>
            <p>Add your services, FAQs and working hours. Your chat widget and booking page are generated instantly, in your colours.</p>
          </div>
          <div className="card">
            <div className="step-num">2</div>
            <h3>Share or embed the chat</h3>
            <p>Paste one script tag into any website, or share your hosted chat link on social media and messaging apps.</p>
          </div>
          <div className="card">
            <div className="step-num">3</div>
            <h3>Watch leads book themselves</h3>
            <p>Visitors are qualified and scored, appointments land in your dashboard, and follow-ups go out automatically until they book.</p>
          </div>
        </div>
      </section>

      <section className="section" id="pricing">
        <h2>Pricing</h2>
        <p className="sub">
          Start free. Paid plans include a 7-day trial, arranged personally —
          request an upgrade inside the app, no card taken here.
        </p>
        <div className="cards">
          {Object.entries(PLANS).map(([key, plan]) => (
            <div className={key === "growth" ? "card pricing-card popular" : "card pricing-card"} key={key}>
              {key === "growth" ? <div className="popular-tag">Most popular</div> : null}
              <h3>{plan.label}</h3>
              <div className="price">
                ${plan.price} <small>/ month</small>
              </div>
              <ul>
                <li>
                  {plan.brandLimit === Infinity
                    ? "Unlimited brands"
                    : `${plan.brandLimit} brand${plan.brandLimit > 1 ? "s" : ""}`}
                </li>
                <li>Chat widget + booking page per brand</li>
                <li>Lead scoring &amp; CRM pipeline</li>
                <li>Email + WhatsApp follow-up automation</li>
                {key !== "free" ? <li>Bring-your-own AI key answering</li> : null}
                {key === "growth" || key === "agency" ? (
                  <li>Twilio bridge calling (your account)</li>
                ) : null}
                {key === "agency" ? <li>Priority support</li> : null}
              </ul>
              <Link href="/register" className="btn">
                {plan.price === 0 ? "Start free" : "Start 7-day trial"}
              </Link>
            </div>
          ))}
        </div>
      </section>

      <section className="section" id="faq">
        <h2>Frequently asked questions</h2>
        <p className="sub">Straight answers, including what ConvertLoop does not do yet.</p>
        <div className="faq-list">
          {FAQS.map(([q, a]) => (
            <div className="card" key={q}>
              <h3>{q}</h3>
              <p>{a}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="cta-band">
          <h2>Your next customer is already on your website.</h2>
          <p className="sub">Give them a chat that answers, qualifies and books — even while you sleep.</p>
          <Link href="/register" className="btn">
            Create your free workspace
          </Link>
        </div>
      </section>

      <footer className="footer">
        ConvertLoop — chat lead capture, appointment booking and follow-up
        automation for agencies and local businesses.
      </footer>
    </>
  );
}
