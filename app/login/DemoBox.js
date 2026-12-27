"use client";

import { useState } from "react";

const DEMO_EMAIL = "demo@convertloop.app";
const DEMO_PASSWORD = "Demo@1234";

export default function DemoBox() {
  const [copied, setCopied] = useState("");

  async function copy(label, value) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied(""), 2000);
    } catch {
      setCopied("");
    }
  }

  return (
    <div className="demo-box">
      <p style={{ margin: "0 0 0.6rem" }}>Just looking around? Try the demo workspace.</p>
      <form method="post" action="/api/auth/login">
        <input type="hidden" name="email" value={DEMO_EMAIL} />
        <input type="hidden" name="password" value={DEMO_PASSWORD} />
        <button className="btn secondary" type="submit" style={{ width: "100%" }}>
          Log in as demo — one click
        </button>
      </form>
      <p className="small" style={{ margin: "0.7rem 0 0.4rem" }}>
        <code>{DEMO_EMAIL}</code> / <code>{DEMO_PASSWORD}</code>
      </p>
      <div style={{ display: "flex", gap: "0.5rem", justifyContent: "center" }}>
        <button
          className="btn secondary small-btn"
          type="button"
          onClick={() => copy("email", DEMO_EMAIL)}
        >
          {copied === "email" ? "Copied ✓" : "Copy email"}
        </button>
        <button
          className="btn secondary small-btn"
          type="button"
          onClick={() => copy("password", DEMO_PASSWORD)}
        >
          {copied === "password" ? "Copied ✓" : "Copy password"}
        </button>
      </div>
    </div>
  );
}
