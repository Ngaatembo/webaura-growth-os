// Per-provider OAuth token exchange. No imports so it is testable anywhere.
// The fetch implementation is injected: tests stub it, the Worker passes the global fetch.
// Credentials come from the environment; they are never returned or logged.

const PROVIDERS: Record<string, { tokenUrl: string }> = {
  facebook: { tokenUrl: "https://graph.facebook.com/v23.0/oauth/access_token" },
  google: { tokenUrl: "https://oauth2.googleapis.com/token" },
  linkedin: { tokenUrl: "https://www.linkedin.com/oauth/v2/accessToken" },
  tiktok: { tokenUrl: "https://open.tiktokapis.com/v2/oauth/token/" },
}

export type OAuthTokens =
  | { success: true; accessToken: string; refreshToken: string | null; expiresAt: string | null }
  | { success: false; error: string }

export function isSupportedProvider(provider: string): boolean {
  return Object.prototype.hasOwnProperty.call(PROVIDERS, provider)
}

function safeMessage(payload: unknown, status: number): string {
  const record = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {}
  const error = record.error
  const raw =
    record.error_description ??
    (error && typeof error === "object" ? (error as Record<string, unknown>).message : error) ??
    record.message
  const text = typeof raw === "string" && raw.trim() ? raw : `HTTP ${status}`
  return text.replace(/[A-Za-z0-9_-]{24,}/g, "[redacted]").slice(0, 200)
}

export async function exchangeCodeForTokens(
  provider: string,
  code: string,
  env: Record<string, string | undefined>,
  fetchImpl: typeof fetch = fetch,
): Promise<OAuthTokens> {
  const config = PROVIDERS[provider]
  if (!config) return { success: false, error: "Unsupported provider" }

  const prefix = provider.toUpperCase()
  const clientId = env[`${prefix}_CLIENT_ID`]
  const clientSecret = env[`${prefix}_CLIENT_SECRET`]
  const redirectUri = env[`${prefix}_REDIRECT_URI`]
  if (!clientId || !clientSecret || !redirectUri) {
    return { success: false, error: "Provider is not configured" }
  }
  if (!code) return { success: false, error: "Missing authorization code" }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    code,
    grant_type: "authorization_code",
  })

  let response: Response
  try {
    response = await fetchImpl(config.tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: body.toString(),
    })
  } catch {
    return { success: false, error: "Could not reach the provider" }
  }

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok || typeof payload.access_token !== "string" || !payload.access_token) {
    return { success: false, error: safeMessage(payload, response.status) }
  }

  const expiresIn = Number(payload.expires_in)
  return {
    success: true,
    accessToken: payload.access_token,
    refreshToken: typeof payload.refresh_token === "string" ? payload.refresh_token : null,
    expiresAt: Number.isFinite(expiresIn) && expiresIn > 0 ? new Date(Date.now() + expiresIn * 1000).toISOString() : null,
  }
}
