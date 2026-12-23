import { test } from "node:test"
import assert from "node:assert/strict"
import { hashPassword, verifyPassword } from "../src/backend/src/lib/passwords.ts"

test("hash format carries the cost, and the right password verifies", async () => {
  const stored = await hashPassword("correct horse battery", 10_000)
  assert.match(stored, /^pbkdf2-sha256\$10000\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/)
  assert.equal(await verifyPassword("correct horse battery", stored), true)
  assert.equal(await verifyPassword("wrong password", stored), false)
})

test("the same password hashes differently (salted)", async () => {
  assert.notEqual(await hashPassword("same password", 10_000), await hashPassword("same password", 10_000))
})

test("short passwords are refused", async () => {
  await assert.rejects(() => hashPassword("short"), /at least 8/)
  await assert.rejects(() => hashPassword(""), /at least 8/)
})

test("malformed, weak and tampered hashes never verify", async () => {
  for (const bad of ["", "plain", "pbkdf2-sha256$1$x$y", "md5$10000$a$b", "pbkdf2-sha256$10000$$"]) {
    assert.equal(await verifyPassword("anything", bad), false, bad)
  }
  const stored = await hashPassword("secret password", 10_000)
  const tampered = stored.slice(0, -2) + (stored.endsWith("==") ? "AA" : "==")
  assert.equal(await verifyPassword("secret password", tampered), false)
})
