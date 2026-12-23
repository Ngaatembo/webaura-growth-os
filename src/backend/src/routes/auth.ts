import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { audit, auditStatement } from '../lib/audit';
import { authenticate, createSession, extendSession, membershipsOf, requireUser, signToken, throttle } from '../lib/auth';
import { dbErrorIncludes, now } from '../lib/d1';
import { email, id, password, required, text } from '../lib/fields';
import { AppError, parseBody } from '../lib/http';
import { hashPassword, verifyPassword } from '../lib/passwords';
import type { AppEnv } from '../lib/types';

export const authRoutes = new Hono<AppEnv>();

const slug = z.string().trim().toLowerCase().min(2).max(60).regex(/^[a-z0-9][a-z0-9-]*$/, 'may only contain letters, numbers and dashes');
const QUARTER_HOUR = 15 * 60;

// Cloudflare sets this header itself, so a client cannot forge it.
const clientIp = (c: Context) => c.req.header('CF-Connecting-IP') ?? 'local';

async function describeUser(db: D1Database, userId: string, tenantId: string | null) {
  const user = await db
    .prepare('SELECT id, email, first_name, last_name, avatar_url, is_platform_admin FROM users WHERE id = ?')
    .bind(userId)
    .first<Record<string, any>>();
  if (!user) throw new AppError(401, 'Session expired');
  const all = await membershipsOf(db, userId);
  const active = all.filter((row) => row.status === 'active');
  const current = active.find((row) => row.tenant_id === tenantId) ?? null;
  return {
    id: user.id,
    email: user.email,
    firstName: user.first_name,
    lastName: user.last_name,
    avatarUrl: user.avatar_url,
    isPlatformAdmin: user.is_platform_admin === 1,
    tenantId: current?.tenant_id ?? null,
    role: current?.role ?? null,
    memberships: active.map((row) => ({ tenantId: row.tenant_id, role: row.role, tenantName: row.tenant_name, tenantSlug: row.tenant_slug })),
    invitations: all.filter((row) => row.status === 'pending').map((row) => ({ id: row.id, role: row.role, tenantName: row.tenant_name })),
  };
}

async function issue(c: Context<AppEnv>, userId: string, sessionId: string, tenantId: string | null) {
  const user = await describeUser(c.env.WEBAURA_DB, userId, tenantId);
  return { token: await signToken(c.env, userId, sessionId, user.tenantId), user };
}

authRoutes.post('/register', async (c) => {
  await throttle(c.env.WEBAURA_DB, `register:${clientIp(c)}`, 10, 3600);
  const input = await parseBody(
    c,
    z.object({ email, password, first_name: required(100), last_name: required(100), tenant_name: text(255), tenant_slug: z.preprocess((value) => value || undefined, slug.optional()) }),
  );
  const db = c.env.WEBAURA_DB;
  const userId = crypto.randomUUID();
  const time = now();
  const statements = [
    db
      .prepare('INSERT INTO users (id, email, password_hash, first_name, last_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(userId, input.email, await hashPassword(input.password), input.first_name, input.last_name, time, time),
  ];
  let tenantId: string | null = null;
  if (input.tenant_name) {
    tenantId = crypto.randomUUID();
    const base = input.tenant_name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
    statements.push(...createTenantStatements(db, tenantId, { name: input.tenant_name, slug: input.tenant_slug ?? `${base || 'workspace'}-${tenantId.slice(0, 6)}` }, userId));
  }
  // One batch is one transaction: never a user without their workspace.
  try {
    await db.batch(statements);
  } catch (error) {
    if (dbErrorIncludes(error, 'tenants.slug')) throw new AppError(409, 'That workspace address is taken');
    if (dbErrorIncludes(error, 'UNIQUE')) throw new AppError(409, 'An account with this email already exists');
    throw error;
  }
  return c.json(await issue(c, userId, await createSession(c.env, userId), tenantId), 201);
});

export function createTenantStatements(
  db: D1Database,
  tenantId: string,
  data: { name: string; slug: string; business_type?: string | null; industry?: string | null; website?: string | null },
  ownerId: string,
): D1PreparedStatement[] {
  const time = now();
  return [
    db
      .prepare('INSERT INTO tenants (id, name, slug, business_type, industry, website, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(tenantId, data.name, data.slug, data.business_type ?? 'other', data.industry ?? null, data.website ?? null, time, time),
    db
      .prepare("INSERT INTO memberships (id, tenant_id, user_id, role, status, created_at, updated_at) VALUES (?, ?, ?, 'owner', 'active', ?, ?)")
      .bind(crypto.randomUUID(), tenantId, ownerId, time, time),
    auditStatement(db, tenantId, { type: 'user', id: ownerId }, 'tenant.created', { type: 'tenant', id: tenantId }),
  ];
}

authRoutes.post('/login', async (c) => {
  const db = c.env.WEBAURA_DB;
  const input = await parseBody(c, z.object({ email, password: z.string().min(1).max(200) }));
  const ip = clientIp(c);
  await throttle(db, `login-ip:${ip}`, 50, QUARTER_HOUR);
  await throttle(db, `login:${input.email}:${ip}`, 10, QUARTER_HOUR);
  // Guards one account against guesses from many addresses.
  await throttle(db, `login-email:${input.email}`, 100, QUARTER_HOUR);

  const user = await db.prepare('SELECT id, password_hash FROM users WHERE lower(email) = ?').bind(input.email).first<{ id: string; password_hash: string }>();
  if (!(await verifyPassword(input.password, user?.password_hash ?? null)) || !user) throw new AppError(401, 'Invalid credentials');

  const [first] = (await membershipsOf(db, user.id)).filter((row) => row.status === 'active');
  return c.json(await issue(c, user.id, await createSession(c.env, user.id), first?.tenant_id ?? null));
});

authRoutes.post('/refresh', async (c) => {
  const { user, tenantId } = await authenticate(c);
  await extendSession(c.env.WEBAURA_DB, user.sessionId);
  return c.json(await issue(c, user.id, user.sessionId, tenantId));
});

authRoutes.get('/me', async (c) => {
  const { user, tenantId } = await authenticate(c);
  return c.json({ user: await describeUser(c.env.WEBAURA_DB, user.id, tenantId) });
});

authRoutes.use('/logout', requireUser);
authRoutes.post('/logout', async (c) => {
  await c.env.WEBAURA_DB.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ?').bind(now(), c.get('user').sessionId).run();
  return c.json({ success: true });
});

authRoutes.use('/switch-tenant', requireUser);
authRoutes.post('/switch-tenant', async (c) => {
  const user = c.get('user');
  const { tenant_id: tenantId } = await parseBody(c, z.object({ tenant_id: id }));
  const memberships = await membershipsOf(c.env.WEBAURA_DB, user.id);
  if (!memberships.some((row) => row.tenant_id === tenantId && row.status === 'active')) throw new AppError(403, 'Not a member of this tenant');
  return c.json(await issue(c, user.id, user.sessionId, tenantId));
});

authRoutes.use('/profile', requireUser);
authRoutes.patch('/profile', async (c) => {
  const { user, tenantId } = await authenticate(c);
  const input = await parseBody(c, z.object({ first_name: required(100), last_name: required(100) }));
  await c.env.WEBAURA_DB.prepare('UPDATE users SET first_name = ?, last_name = ?, updated_at = ? WHERE id = ?').bind(input.first_name, input.last_name, now(), user.id).run();
  return c.json({ user: await describeUser(c.env.WEBAURA_DB, user.id, tenantId) });
});

authRoutes.use('/password', requireUser);
authRoutes.post('/password', async (c) => {
  const db = c.env.WEBAURA_DB;
  const user = c.get('user');
  await throttle(db, `password:${user.id}`, 10, QUARTER_HOUR);
  const input = await parseBody(c, z.object({ current_password: z.string().min(1).max(200), new_password: password }));
  const stored = await db.prepare('SELECT password_hash FROM users WHERE id = ?').bind(user.id).first<string>('password_hash');
  // 400, not 401: the UI treats 401 as "logged out".
  if (!(await verifyPassword(input.current_password, stored))) throw new AppError(400, 'Current password is wrong');
  const time = now();
  await db.batch([
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').bind(await hashPassword(input.new_password), time, user.id),
    db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id <> ? AND revoked_at IS NULL').bind(time, user.id, user.sessionId),
    auditStatement(db, null, { type: 'user', id: user.id }, 'user.password_changed', { type: 'user', id: user.id }),
  ]);
  return c.json({ success: true });
});

authRoutes.use('/invitations/*', requireUser);
authRoutes.post('/invitations/:id/accept', async (c) => {
  const user = c.get('user');
  const row = await c.env.WEBAURA_DB.prepare("UPDATE memberships SET status = 'active', updated_at = ? WHERE id = ? AND user_id = ? AND status = 'pending' RETURNING tenant_id")
    .bind(now(), c.req.param('id'), user.id)
    .first<{ tenant_id: string }>();
  if (!row) throw new AppError(404, 'Invitation not found');
  await audit(c.env.WEBAURA_DB, row.tenant_id, { type: 'user', id: user.id }, 'member.joined', { type: 'membership', id: c.req.param('id') });
  return c.json(await issue(c, user.id, user.sessionId, row.tenant_id));
});
