import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { z } from 'zod';

// An error that is safe to show to the caller. Anything else becomes a generic 500.
export class AppError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

const MAX_BODY_BYTES = 256 * 1024;

const toSnake = (key: string) => key.replace(/[A-Z]/g, (char) => `_${char.toLowerCase()}`);

// The UI sends a mix of camelCase and snake_case. Normalise top-level keys once,
// here, so column names are the only spelling the rest of the backend sees.
export async function parseBody<S extends z.ZodTypeAny>(c: Context, schema: S): Promise<z.output<S>> {
  const text = await c.req.text();
  if (text.length > MAX_BODY_BYTES) throw new AppError(413, 'Request body too large');
  let raw: unknown;
  try {
    raw = text ? JSON.parse(text) : {};
  } catch {
    throw new AppError(400, 'Invalid JSON body');
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    raw = Object.fromEntries(Object.entries(raw).map(([key, value]) => [toSnake(key), value]));
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new AppError(400, `${issue.path.join('.') || 'body'}: ${issue.message}`, 'VALIDATION');
  }
  return result.data;
}

export function pagination(c: Context): { limit: number; offset: number } {
  const int = (name: string, fallback: number) => {
    const value = Number.parseInt(c.req.query(name) ?? '', 10);
    return Number.isFinite(value) ? value : fallback;
  };
  return { limit: Math.min(Math.max(int('limit', 50), 1), 100), offset: Math.max(int('offset', 0), 0) };
}

// The UI sends `status=all` (or an empty value) to mean "no filter".
export function filterParam(c: Context, name: string): string | undefined {
  const value = c.req.query(name);
  return value && value !== 'all' ? value : undefined;
}

export function idempotencyKey(c: Context): string | null {
  const key = c.req.header('Idempotency-Key');
  if (!key) return null;
  if (!/^[\w:.-]{8,128}$/.test(key)) throw new AppError(400, 'Invalid Idempotency-Key header');
  return key;
}
