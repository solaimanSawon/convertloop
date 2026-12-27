import { NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/lib/db";
import { verifyPassword } from "@/lib/password";
import {
  checkOrigin,
  createSessionToken,
  sessionCookieOptions,
  SESSION_COOKIE,
  loginRateLimited,
  recordLoginFailure,
  clearLoginFailures,
} from "@/lib/auth";

const schema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(200),
});

export async function POST(request) {
  if (!checkOrigin(request)) {
    return NextResponse.json({ error: "Bad origin" }, { status: 403 });
  }
  const form = await request.formData();
  const parsed = schema.safeParse({
    email: form.get("email"),
    password: form.get("password"),
  });
  const loginUrl = new URL("/login", request.url);
  if (!parsed.success) {
    loginUrl.searchParams.set("error", "Enter a valid email and password");
    return NextResponse.redirect(loginUrl, 303);
  }
  const { email, password } = parsed.data;

  if (await loginRateLimited(email)) {
    loginUrl.searchParams.set(
      "error",
      "Too many failed attempts. Please wait 15 minutes and try again.",
    );
    return NextResponse.redirect(loginUrl, 303);
  }

  const [user] = await query("SELECT id, password_hash FROM users WHERE email = $1", [email]);
  const ok = user && (await verifyPassword(password, user.password_hash));
  if (!ok) {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "";
    await recordLoginFailure(email, ip);
    loginUrl.searchParams.set("error", "Email or password is incorrect");
    return NextResponse.redirect(loginUrl, 303);
  }

  await clearLoginFailures(email);
  const { token, expires } = await createSessionToken(user.id);
  const res = NextResponse.redirect(new URL("/dashboard", request.url), 303);
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(expires));
  return res;
}
