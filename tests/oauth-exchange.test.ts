import { test } from "node:test"
import assert from "node:assert/strict"
import { exchangeCodeForTokens, isSupportedProvider } from "../src/backend/src/services/oauth-exchange.ts"

const SECRET = "super-secret-value-0123456789abcdef"
const env = {
  FACEBOOK_CLIENT_ID: "app-id",
  FACEBOOK_CLIENT_SECRET: SECRET,
  FACEBOOK_REDIRECT_URI: "https://app.example/cb",
}

test("unsupported provider and missing config fail cleanly", async () => {
  assert.equal(isSupportedProvider("facebook"), true)
  assert.equal(isSupportedProvider("myspace"), false)
  assert.deepEqual(await exchangeCodeForTokens("myspace", "code", env), { success: false, error: "Unsupported provider" })
  assert.deepEqual(await exchangeCodeForTokens("facebook", "code", {}), { success: false, error: "Provider is not configured" })
})

test("a successful exchange posts the code and parses tokens", async () => {
  let seenUrl = ""
  let seenBody = ""
  const fake = async (url: unknown, init: unknown) => {
    seenUrl = String(url)
    seenBody = String((init as { body: string }).body)
    return new Response(JSON.stringify({ access_token: "EAAG-token", refresh_token: "refresh", expires_in: 3600 }), { status: 200 })
  }
  const result = await exchangeCodeForTokens("facebook", "auth-code", env, fake as never)
  assert.equal(result.success, true)
  assert.equal(result.success && result.accessToken, "EAAG-token")
  assert.equal(result.success && result.refreshToken, "refresh")
  assert.ok(result.success && result.expiresAt)
  assert.match(seenUrl, /graph\.facebook\.com/)
  const params = new URLSearchParams(seenBody)
  assert.equal(params.get("code"), "auth-code")
  assert.equal(params.get("client_id"), "app-id")
  assert.equal(params.get("grant_type"), "authorization_code")
  assert.equal(params.get("redirect_uri"), "https://app.example/cb")
})

test("errors are reported but the client secret is never echoed", async () => {
  const fake = async () => new Response(JSON.stringify({ error: { message: `Bad code ${SECRET}` } }), { status: 400 })
  const result = await exchangeCodeForTokens("facebook", "bad", env, fake as never)
  assert.equal(result.success, false)
  assert.ok(result.success === false && !result.error.includes(SECRET))
  assert.ok(result.success === false && result.error.includes("[redacted]"))

  const rejected = async () => new Response(JSON.stringify({ error_description: "denied" }), { status: 401 })
  const second = await exchangeCodeForTokens("facebook", "bad", env, rejected as never)
  assert.ok(second.success === false && second.error === "denied")
})

test("network failure returns a clear message", async () => {
  const boom = async () => {
    throw new Error("network down")
  }
  assert.deepEqual(await exchangeCodeForTokens("facebook", "code", env, boom as never), {
    success: false,
    error: "Could not reach the provider",
  })
})
