import { test } from "node:test";
import assert from "node:assert/strict";
process.env.APP_SECRET = "test-secret";
const { signSessionToken, verifySessionToken } = await import("../lib/session-token.js");
test("signed session token verifies and carries uid", () => {
  const { token } = signSessionToken(42);
  assert.equal(verifySessionToken(token).uid, 42);
});
test("tampered session token is rejected", () => {
  const { token } = signSessionToken(42);
  const [p, s] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ uid: 1, exp: Date.now() + 999999 })).toString("base64url");
  assert.equal(verifySessionToken(`${forged}.${s}`), null);
  assert.equal(verifySessionToken("garbage"), null);
  assert.equal(verifySessionToken(null), null);
});
