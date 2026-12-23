// AES-GCM encryption for stored provider tokens.
// Key: TOKEN_ENCRYPTION_KEY, a base64 32-byte value. Never log the key or the plaintext.

const encoder = new TextEncoder()

function toBase64(bytes: Uint8Array): string {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), char => char.charCodeAt(0))
}

async function importKey(secret: string): Promise<CryptoKey> {
  const raw = fromBase64(secret)
  if (raw.length !== 32) throw new Error("TOKEN_ENCRYPTION_KEY must be a base64 32-byte key")
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"])
}

export async function encryptToken(plain: string, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await importKey(secret), encoder.encode(plain)),
  )
  return `v1.${toBase64(iv)}.${toBase64(cipher)}`
}

export async function decryptToken(stored: string, secret: string): Promise<string> {
  const [version, ivPart, cipherPart] = String(stored).split(".")
  if (version !== "v1" || !ivPart || !cipherPart) throw new Error("Malformed encrypted token")
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(ivPart) },
    await importKey(secret),
    fromBase64(cipherPart),
  )
  return new TextDecoder().decode(plain)
}
