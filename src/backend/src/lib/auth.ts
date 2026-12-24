import type { Context, MiddlewareHandler } from 'hono';
import { createMiddleware } from 'hono/factory';
import { sign, verify } from 'hono/jwt';
import { TenantStore, now } from './d1';
import { AppError } from './http';
import { sha256Hex } from './crypto';
import { roleCan, type Capability, type TenantRole } from './permissions';
import type { AppEnv, Env, SessionUser } from './types';

const SESSION_SECONDS = 60 * 60 * 24 * 7;

function jwtSecret(env: Env): string {
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) {
    throw new AppError(503, 'Authentication is not configured', 'AUTH_NOT_CONFIGURED');
  }
  return env.JWT_SECRET;
}

export interface MembershipRow {
  tenant_id: string;
  role: TenantRole;
  status: string;
  id: string;
  tenant_name: string;
  tenant_slug: string;
}

export async function membershipsOf(db: D1Database, userId: string): Promise<MembershipRow[]> {
  const { results } = await db
    .prepare(
      `SELECT m.id, m.tenant_id, m.role, m.status, t.name AS tenant_name, t.slug AS tenant_slug
       FROM memberships m JOIN tenants t ON t.id = m.tenant_id
       WHERE m.user_id = ? AND m.status IN ('active', 'pending') ORDER BY m.created_at, m.id`,
    )
    .bind(userId)
    .all<MembershipRow>();
  return results;
}

// The token says who you are and which tenant you picked. What you may do is read
// from the database on every request, so removing a member takes effect at once.
export async function signToken(env: Env, userId: string, sessionId: string, tenantId: string | null): Promise<string> {
  const iat = Math.floor(Date.now() / 1000);
  return sign({ sub: userId, sid: sessionId, tenant_id: tenantId, iat, exp: iat + SESSION_SECONDS }, jwtSecret(env), 'HS256');
}

const sessionExpiry = () => new Date(Date.now() + SESSION_SECONDS * 1000).toISOString();

export async function createSession(env: Env, userId: string): Promise<string> {
  jwtSecret(env);
  const id = crypto.randomUUID();
  await env.WEBAURA_DB.prepare('INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').bind(id, userId, sessionExpiry(), now()).run();
  return id;
}

export async function extendSession(db: D1Database, sessionId: string): Promise<void> {
  await db.prepare('UPDATE sessions SET expires_at = ? WHERE id = ? AND revoked_at IS NULL').bind(sessionExpiry(), sessionId).run();
}

export async function authenticate(c: Context<AppEnv>): Promise<{ user: SessionUser; tenantId: string | null }> {
  const secret = jwtSecret(c.env);
  const header = c.req.header('Authorization');
  if (!header?.startsWith('Bearer ')) throw new AppError(401, 'Missing token');
  let payload: Record<string, unknown>;
  try {
    payload = await verify(header.slice(7), secret, 'HS256');
  } catch {
    throw new AppError(401, 'Invalid token');
  }
  const row = await c.env.WEBAURA_DB.prepare(
    `SELECT u.id, u.email, u.is_platform_admin FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = ? AND s.user_id = ? AND s.revoked_at IS NULL AND s.expires_at > ?`,
  )
    .bind(String(payload.sid ?? ''), String(payload.sub ?? ''), now())
    .first<{ id: string; email: string; is_platform_admin: number }>();
  if (!row) throw new AppError(401, 'Session expired');
  return {
    user: { id: row.id, email: row.email, sessionId: String(payload.sid), isPlatformAdmin: row.is_platform_admin === 1 },
    tenantId: typeof payload.tenant_id === 'string' ? payload.tenant_id : null,
  };
}

export const requireUser: MiddlewareHandler<AppEnv> = createMiddleware<AppEnv>(async (c, next) => {
  c.set('user', (await authenticate(c)).user);
  await next();
});

// Separate from tenant roles, and it opens no tenant: tenant data still needs a membership.
export const requirePlatformAdmin: MiddlewareHandler<AppEnv> = createMiddleware<AppEnv>(async (c, next) => {
  const { user } = await authenticate(c);
  if (!user.isPlatformAdmin) throw new AppError(403, 'Insufficient permissions');
  c.set('user', user);
  await next();
});

export const requireTenant: MiddlewareHandler<AppEnv> = createMiddleware<AppEnv>(async (c, next) => {
  const { user, tenantId } = await authenticate(c);
  c.set('user', user);
  if (!tenantId) throw new AppError(400, 'No tenant context', 'NO_TENANT');
  const role = await c.env.WEBAURA_DB.prepare("SELECT role FROM memberships WHERE user_id = ? AND tenant_id = ? AND status = 'active'")
    .bind(user.id, tenantId)
    .first<TenantRole>('role');
  if (!role) throw new AppError(403, 'Not a member of this tenant');
  c.set('tenant', { id: tenantId, role, store: new TenantStore(c.env.WEBAURA_DB, tenantId), can: (capability) => roleCan(role, capability) });
  await next();
});

export function requireCapability(capability: Capability): MiddlewareHandler<AppEnv> {
  return createMiddleware<AppEnv>(async (c, next) => {
    if (!c.get('tenant').can(capability)) throw new AppError(403, 'Insufficient permissions');
    await next();
  });
}

// Fixed-window limiter. The increment is one atomic statement, so parallel
// guesses cannot slip under the limit.
export async function throttle(db: D1Database, name: string, limit: number, windowSeconds: number): Promise<void> {
  const time = now();
  const windowEnd = new Date(Date.now() + windowSeconds * 1000).toISOString();
  const attempts = await db
    .prepare(
      `INSERT INTO auth_throttle (key, attempts, window_ends_at) VALUES (?1, 1, ?2)
       ON CONFLICT (key) DO UPDATE SET
         attempts = CASE WHEN window_ends_at <= ?3 THEN 1 ELSE attempts + 1 END,
         window_ends_at = CASE WHEN window_ends_at <= ?3 THEN ?2 ELSE window_ends_at END
       RETURNING attempts`,
    )
    .bind(await sha256Hex(name), windowEnd, time)
    .first<number>('attempts');
  if ((attempts ?? 0) > limit) throw new AppError(429, 'Too many attempts. Try again later.', 'THROTTLED');
}
