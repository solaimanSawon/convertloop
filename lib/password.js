import { randomBytes, scrypt, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);

/** Hash a password with scrypt + random salt. Format: scrypt:<saltHex>:<hashHex> */
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64);
  return `scrypt:${salt.toString("hex")}:${hash.toString("hex")}`;
}

export async function verifyPassword(password, stored) {
  try {
    const [scheme, saltHex, hashHex] = String(stored).split(":");
    if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
    const expected = Buffer.from(hashHex, "hex");
    const actual = await scryptAsync(password, Buffer.from(saltHex, "hex"), expected.length);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** Unguessable token (sessions, widget keys). */
export function randomToken(bytes = 32) {
  return randomBytes(bytes).toString("base64url");
}

/** Only the SHA-256 hash of a session token is stored in the database. */
export function hashToken(token) {
  return createHash("sha256").update(String(token)).digest("hex");
}
