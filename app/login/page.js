import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Log in — ConvertLoop" };

export default async function LoginPage({ searchParams }) {
  if (await getCurrentUser()) redirect("/dashboard");
  const params = await searchParams;
  return (
    <>
      <header className="topbar">
        <Link href="/" className="logo">
          Follow<span>Sathi</span>
        </Link>
        <nav>
          <Link href="/register">Create account</Link>
        </nav>
      </header>
      <main className="auth-wrap">
        <div className="card">
          <h1 style={{ fontSize: "1.5rem" }}>Welcome back</h1>
          <p className="muted">Log in to your ConvertLoop workspace.</p>
          {params?.error ? <div className="error-box">{params.error}</div> : null}
          {params?.notice ? <div className="notice">{params.notice}</div> : null}
          <form method="post" action="/api/auth/login">
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" name="email" type="email" required autoComplete="email" />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                name="password"
                type="password"
                required
                autoComplete="current-password"
              />
            </div>
            <button className="btn" type="submit" style={{ width: "100%" }}>
              Log in
            </button>
          </form>
          <p className="muted small" style={{ marginTop: "1rem" }}>
            Demo account: demo@convertloop.app / Demo@1234
          </p>
          <p className="small">
            New to ConvertLoop? <Link href="/register">Create a free account</Link>
          </p>
        </div>
      </main>
    </>
  );
}
