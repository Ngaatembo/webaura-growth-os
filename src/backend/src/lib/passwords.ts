// Password hashing with PBKDF2-SHA256 (WebCrypto). No imports - testable anywhere.
// Format: pbkdf2-sha256$<iterations>$<salt>$<hash> so the cost can be raised later.

const encoder = new TextEncoder()
const DEFAULT_ITERATIONS = 100_000
const MIN_PASSWORD = 8

function toBase64(bytes: Uint8Array): string {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), char => char.charCodeAt(0))
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"])
  return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256)
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let index = 0; index < a.length; index++) diff |= a[index] ^ b[index]
  return diff === 0
}

export async function hashPassword(password: string, iterations = DEFAULT_ITERATIONS): Promise<string> {
  if (typeof password !== "string" || password.length < MIN_PASSWORD) {
    throw new Error(`Password must be at least ${MIN_PASSWORD} characters`)
  }
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const hash = new Uint8Array(await derive(password, salt, iterations))
  return `pbkdf2-sha256$${iterations}$${toBase64(salt)}$${toBase64(hash)}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  try {
    const [scheme, iterationsRaw, saltRaw, hashRaw] = String(stored).split("$")
    if (scheme !== "pbkdf2-sha256") return false
    const iterations = Number(iterationsRaw)
    if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 1_000_000) return false
    const salt = fromBase64(saltRaw)
    const expected = fromBase64(hashRaw)
    if (!salt.length || !expected.length) return false
    const actual = new Uint8Array(await derive(password, salt, iterations))
    return constantTimeEqual(actual, expected)
  } catch {
    return false
  }
}
