import { NextResponse } from "next/server";
import { z } from "zod";
import { query, createBrandWithDefaults, logActivity } from "@/lib/db";
import { hashPassword, randomToken } from "@/lib/password";
import { slugify } from "@/lib/domain";
import {
  checkOrigin,
  createSessionToken,
  sessionCookieOptions,
  SESSION_COOKIE,
  BRAND_COOKIE,
} from "@/lib/auth";

const schema = z.object({
  name: z.string().trim().min(1, "Your name is required").max(200),
  agency_name: z.string().trim().max(200),
  brand_name: z.string().trim().min(1, "Your first brand / business name is required").max(200),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
});

export async function POST(request) {
  if (!checkOrigin(request)) {
    return NextResponse.json({ error: "Bad origin" }, { status: 403 });
  }
  const form = await request.formData();
  const parsed = schema.safeParse({
    name: form.get("name"),
    agency_name: form.get("agency_name") || "",
    brand_name: form.get("brand_name"),
    email: form.get("email"),
    password: form.get("password"),
  });
  const registerUrl = new URL("/register", request.url);
  if (!parsed.success) {
    registerUrl.searchParams.set("error", parsed.error.issues[0].message);
    return NextResponse.redirect(registerUrl, 303);
  }
  const v = parsed.data;

  const existing = await query("SELECT id FROM users WHERE email = $1", [v.email]);
  if (existing.length) {
    registerUrl.searchParams.set("error", "An account with this email already exists. Please log in.");
    return NextResponse.redirect(registerUrl, 303);
  }

  const [user] = await query(
    `INSERT INTO users (email, password_hash, name, agency_name, plan)
     VALUES ($1,$2,$3,$4,'free') RETURNING id`,
    [v.email, await hashPassword(v.password), v.name, v.agency_name],
  );

  // First brand is created automatically with services, FAQs and follow-ups.
  let slug = slugify(v.brand_name);
  const taken = await query("SELECT id FROM brands WHERE slug=$1", [slug]);
  if (taken.length) slug = `${slug}-${randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, "")}`;
  const brand = await createBrandWithDefaults(user.id, { name: v.brand_name, slug });
  await logActivity(user.id, brand.id, "account_created",
    `Welcome to ConvertLoop — brand “${v.brand_name}” is ready.`);

  const { token, expires } = await createSessionToken(user.id);
  const res = NextResponse.redirect(new URL("/dashboard", request.url), 303);
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(expires));
  res.cookies.set(BRAND_COOKIE, String(brand.id), {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365,
  });
  return res;
}
