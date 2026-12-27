import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

// AES-256-GCM encryption for brand-owned credentials (AI API key, Twilio
// token). The key is derived from APP_SECRET. Encrypted values are stored in
// the DB and NEVER returned to the client — the UI only shows
// "configured / not configured".

function key() {
  const secret = process.env.APP_SECRET;
  if (!secret) return null;
  return createHash("sha256").update(secret).digest();
}

export function appSecretConfigured() {
  return Boolean(process.env.APP_SECRET);
}

/** Returns "v1:<iv>:<tag>:<ciphertext>" (base64 parts), or null if APP_SECRET unset. */
export function encryptSecret(plaintext) {
  const k = key();
  if (!k || !plaintext) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  const ct = Buffer.concat([cipher.update(String(plaintext), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${ct.toString("base64")}`;
}

export function decryptSecret(stored) {
  const k = key();
  if (!k || !stored) return null;
  try {
    const [version, ivB64, tagB64, ctB64] = String(stored).split(":");
    if (version !== "v1") return null;
    const decipher = createDecipheriv("aes-256-gcm", k, Buffer.from(ivB64, "base64"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(ctB64, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}
