import crypto from "node:crypto";

// Stateless signed session token: base64url(payload).base64url(hmac)
// Payload: { uid, exp } — no secrets inside. Signed with APP_SECRET so it
// cannot be forged, and it verifies on any server instance without a
// database lookup (important on serverless, where each request may land
// on a different instance).
function secret() {
  return process.env.APP_SECRET || "convertloop-dev-secret-change-in-production";
}
function b64url(buf) {
  return Buffer.from(buf).toString("base64url");
}
export function signSessionToken(userId, days = 30) {
  const exp = Date.now() + days * 86400000;
  const payload = b64url(JSON.stringify({ uid: userId, exp }));
  const sig = crypto.createHmac("sha256", secret()).update(payload).digest();
  return { token: `${payload}.${b64url(sig)}`, expires: new Date(exp) };
}
export function verifySessionToken(token) {
  if (!token || typeof token !== "string") return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = crypto.createHmac("sha256", secret()).update(payload).digest();
  let given;
  try { given = Buffer.from(sig, "base64url"); } catch { return null; }
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data.uid || !data.exp || data.exp < Date.now()) return null;
    return data;
  } catch { return null; }
}
