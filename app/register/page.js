import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Create account — ConvertLoop" };

export default async function RegisterPage({ searchParams }) {
  if (await getCurrentUser()) redirect("/dashboard");
  const params = await searchParams;
  return (
    <>
      <header className="topbar">
        <Link href="/" className="logo">
          Convert<span>Loop</span>
        </Link>
        <nav>
          <Link href="/login">Log in</Link>
        </nav>
      </header>
      <main className="auth-wrap">
        <div className="card">
          <h1 style={{ fontSize: "1.5rem" }}>Create your workspace</h1>
          <p className="muted">
            Free plan, no card required. Your first brand — with chat widget,
            booking page and follow-up sequence — is created automatically.
          </p>
          {params?.error ? <div className="error-box">{params.error}</div> : null}
          <form method="post" action="/api/auth/register">
            <div className="field">
              <label htmlFor="name">Your name</label>
              <input id="name" name="name" required autoComplete="name" />
            </div>
            <div className="field">
              <label htmlFor="agency_name">Agency / company name</label>
              <input id="agency_name" name="agency_name" autoComplete="organization" />
            </div>
            <div className="field">
              <label htmlFor="brand_name">First brand / business name</label>
              <input
                id="brand_name"
                name="brand_name"
                required
                placeholder="e.g. BrightSmile Dental"
              />
            </div>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" name="email" type="email" required autoComplete="email" />
            </div>
            <div className="field">
              <label htmlFor="password">Password (at least 8 characters)</label>
              <input
                id="password"
                name="password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
              />
            </div>
            <button className="btn" type="submit" style={{ width: "100%" }}>
              Create free account
            </button>
          </form>
          <p className="small" style={{ marginTop: "1rem" }}>
            Already have an account? <Link href="/login">Log in</Link>
          </p>
        </div>
      </main>
    </>
  );
}
