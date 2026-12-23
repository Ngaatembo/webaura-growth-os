import { test } from "node:test"
import assert from "node:assert/strict"
import { encryptToken, decryptToken } from "../src/backend/src/lib/token-crypto.ts"

const KEY = btoa("0123456789abcdef0123456789abcdef")

test("tokens round-trip and are not stored in plaintext", async () => {
  const stored = await encryptToken("EAAG-secret-token", KEY)
  assert.match(stored, /^v1\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/)
  assert.ok(!stored.includes("EAAG-secret-token"))
  assert.equal(await decryptToken(stored, KEY), "EAAG-secret-token")
})

test("the same token encrypts differently each time (random IV)", async () => {
  assert.notEqual(await encryptToken("same", KEY), await encryptToken("same", KEY))
})

test("a wrong key, tampering or a bad format fails", async () => {
  const stored = await encryptToken("secret", KEY)
  const otherKey = btoa("fedcba9876543210fedcba9876543210")
  await assert.rejects(() => decryptToken(stored, otherKey))
  await assert.rejects(() => decryptToken(stored.slice(0, -4) + "AAAA", KEY))
  await assert.rejects(() => decryptToken("plaintext", KEY))
  await assert.rejects(() => decryptToken("v2.a.b", KEY))
  await assert.rejects(() => encryptToken("x", btoa("short")))
})
