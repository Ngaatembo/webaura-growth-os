import { constantTimeEqual, fromBase64, toBase64 } from './crypto';

// Format shared with accounts that already exist in the live database:
// pbkdf2-sha256$<iterations>$<salt>$<hash>. 100,000 is the most Workers allows per call.
const ITERATIONS = 100_000;

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2-sha256$${ITERATIONS}$${toBase64(salt)}$${toBase64(await derive(password, salt, ITERATIONS))}`;
}

const DUMMY = `pbkdf2-sha256$${ITERATIONS}$${toBase64(new Uint8Array(16))}$${toBase64(new Uint8Array(32))}`;

// Pass null for an unknown user: the same work is done, so timing does not
// reveal which email addresses are registered.
export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  const [scheme, rawIterations, salt, hash] = (stored ?? DUMMY).split('$');
  const iterations = Number(rawIterations);
  if (scheme !== 'pbkdf2-sha256' || !Number.isInteger(iterations) || iterations < 10_000 || iterations > ITERATIONS) return false;
  try {
    const matches = constantTimeEqual(await derive(password, fromBase64(salt), iterations), fromBase64(hash));
    return matches && stored !== null;
  } catch {
    return false;
  }
}
