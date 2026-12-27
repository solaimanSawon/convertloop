import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { query } from "./db.js";
import { signSessionToken, verifySessionToken } from "./session-token.js";

export const SESSION_COOKIE = "ls_session";
export const BRAND_COOKIE = "ls_brand";
const SESSION_DAYS = 30;

// Secure cookies only over HTTPS (Vercel or https APP_URL); on local
// http://localhost they would never be sent back and login would look broken.
function secureCookie() {
  return (
    process.env.VERCEL === "1" ||
    (process.env.APP_URL || "").startsWith("https://") ||
    (process.env.NEXT_PUBLIC_APP_URL || "").startsWith("https://")
  );
}

export async function createSessionToken(userId) {
  // Stateless signed token (see lib/session-token.js): verifies on any
  // serverless instance, unlike a DB-row session on ephemeral storage.
  return signSessionToken(userId, SESSION_DAYS);
}

export function sessionCookieOptions(expires) {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookie(),
    path: "/",
    expires,
  };
}

export async function destroySession() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  jar.delete(BRAND_COOKIE);
}

export async function getCurrentUser() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const data = verifySessionToken(token);
  if (!data) return null;
  const rows = await query(
    "SELECT id, email, name, agency_name, plan FROM users WHERE id = $1",
    [data.uid],
  );
  return rows[0] || null;
}

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** All brands owned by the user, oldest first. Never includes secret columns. */
export async function getUserBrands(userId) {
  return query(
    `SELECT id, user_id, name, slug, widget_key, accent, welcome_message,
            open_hour, close_hour, slot_minutes, work_days,
            (ai_api_key_enc IS NOT NULL) AS ai_configured, ai_base_url, ai_model,
            (twilio_sid_enc IS NOT NULL AND twilio_token_enc IS NOT NULL) AS twilio_configured,
            twilio_from, agent_phone
     FROM brands WHERE user_id = $1 ORDER BY created_at, id`,
    [userId],
  );
}

/**
 * The currently selected brand (cookie), always ownership-checked.
 * Falls back to the user's first brand.
 */
export async function getCurrentBrand(user) {
  const brands = await getUserBrands(user.id);
  if (!brands.length) return { brand: null, brands };
  const jar = await cookies();
  const selectedId = Number(jar.get(BRAND_COOKIE)?.value);
  const brand = brands.find((b) => b.id === selectedId) || brands[0];
  return { brand, brands };
}

/** Fetch one brand only if it belongs to the user (cross-user access = null). */
export async function getOwnedBrand(userId, brandId) {
  const rows = await query(
    `SELECT id, user_id, name, slug, widget_key, accent, welcome_message,
            open_hour, close_hour, slot_minutes, work_days,
            (ai_api_key_enc IS NOT NULL) AS ai_configured, ai_base_url, ai_model,
            (twilio_sid_enc IS NOT NULL AND twilio_token_enc IS NOT NULL) AS twilio_configured,
            twilio_from, agent_phone
     FROM brands WHERE id = $1 AND user_id = $2`,
    [brandId, userId],
  );
  return rows[0] || null;
}

export function checkOrigin(request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Basic in-memory rate limit for public endpoints (per IP + bucket). */
const rateBuckets = (globalThis.__convertloopRate ??= new Map());
export function publicRateLimited(request, bucket, limit = 30, windowMs = 60000) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const hits = (rateBuckets.get(key) || []).filter((t) => now - t < windowMs);
  hits.push(now);
  rateBuckets.set(key, hits);
  return hits.length > limit;
}

export async function loginRateLimited(email) {
  const rows = await query(
    `SELECT COUNT(*)::int AS n FROM login_attempts
     WHERE email = $1 AND attempted_at > now() - interval '15 minutes'`,
    [email],
  );
  return rows[0].n >= 10;
}

export async function recordLoginFailure(email, ip) {
  await query("INSERT INTO login_attempts (email, ip) VALUES ($1,$2)", [email, ip || ""]);
}

export async function clearLoginFailures(email) {
  await query("DELETE FROM login_attempts WHERE email = $1", [email]);
}
