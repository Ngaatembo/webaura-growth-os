import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { sign, verify } from 'hono/jwt';
import type { AppEnv } from '../lib/types';
import { hashPassword, verifyPassword } from '../lib/passwords';

const authRoutes = new Hono<AppEnv>();

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  tenantName: z.string().min(1).optional(),
  tenantSlug: z.string().min(1).regex(/^[a-z0-9-]+$/).optional(),
});
const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });
const switchTenantSchema = z.object({ tenantId: z.string().min(1) });

const WEEK_SECONDS = 60 * 60 * 24 * 7;

function database(env: AppEnv['Bindings']): D1Database {
  if (!env.WEBAURA_DB) throw new Error('D1 database is not configured');
  return env.WEBAURA_DB;
}

async function issueToken(secret: string, user: { id: string; email: string }, tenantId: string | null, role: string) {
  const now = Math.floor(Date.now() / 1000);
  return sign({ sub: user.id, email: user.email, tenant_id: tenantId, role, iat: now, exp: now + WEEK_SECONDS }, secret);
}

type Membership = { tenant_id: string; role: string; tenant_name: string; tenant_slug: string };

async function membershipsFor(db: D1Database, userId: string): Promise<Membership[]> {
  const result = await db
    .prepare("SELECT m.tenant_id, m.role, t.name AS tenant_name, t.slug AS tenant_slug FROM memberships m JOIN tenants t ON t.id = m.tenant_id WHERE m.user_id = ? AND m.status = 'active' ORDER BY m.created_at ASC")
    .bind(userId)
    .all();
  return (result.results || []) as Membership[];
}

function publicMemberships(list: Membership[]) {
  return list.map(m => ({ tenantId: m.tenant_id, role: m.role, tenantName: m.tenant_name, tenantSlug: m.tenant_slug }));
}

// Register: create the user in D1 and optionally their first tenant.
authRoutes.post('/register', zValidator('json', registerSchema), async (c) => {
  const { email, password, firstName, lastName, tenantName, tenantSlug } = c.req.valid('json');
  try {
    const db = database(c.env);
    if (await db.prepare('SELECT id FROM users WHERE email = ?').bind(email).first()) {
      return c.json({ error: 'Email already registered' }, 400);
    }
    if (tenantSlug && await db.prepare('SELECT id FROM tenants WHERE slug = ?').bind(tenantSlug).first()) {
      return c.json({ error: 'Tenant slug already taken' }, 400);
    }
    const userId = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    await db.prepare('INSERT INTO users (id, email, password_hash, first_name, last_name) VALUES (?, ?, ?, ?, ?)')
      .bind(userId, email, passwordHash, firstName, lastName).run();

    let tenantId: string | null = null;
    let role = 'user';
    if (tenantName && tenantSlug) {
      tenantId = crypto.randomUUID();
      await db.batch([
        db.prepare("INSERT INTO tenants (id, name, slug, business_type) VALUES (?, ?, ?, 'other')").bind(tenantId, tenantName, tenantSlug),
        db.prepare("INSERT INTO memberships (id, tenant_id, user_id, role, status) VALUES (?, ?, ?, 'owner', 'active')").bind(crypto.randomUUID(), tenantId, userId),
      ]);
      role = 'owner';
    }
    const token = await issueToken(c.env.JWT_SECRET, { id: userId, email }, tenantId, role);
    return c.json({ token, user: { id: userId, email, firstName, lastName, tenantId, role } });
  } catch (error) {
    console.error('Registration error:', error);
    return c.json({ error: error instanceof Error ? error.message : 'Internal server error' }, 500);
  }
});

// Login: verify the stored hash, then issue a JWT.
authRoutes.post('/login', zValidator('json', loginSchema), async (c) => {
  const { email, password } = c.req.valid('json');
  try {
    const db = database(c.env);
    const user = await db.prepare('SELECT id, email, password_hash, first_name, last_name FROM users WHERE email = ?')
      .bind(email).first<{ id: string; email: string; password_hash: string; first_name: string; last_name: string }>();
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return c.json({ error: 'Invalid credentials' }, 401);
    }
    const list = await membershipsFor(db, user.id);
    const active = list[0];
    const token = await issueToken(c.env.JWT_SECRET, user, active?.tenant_id ?? null, active?.role ?? 'user');
    return c.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        tenantId: active?.tenant_id ?? null,
        role: active?.role ?? 'user',
        memberships: publicMemberships(list),
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    return c.json({ error: error instanceof Error ? error.message : 'Internal server error' }, 500);
  }
});

// Refresh: re-check the user and memberships, then issue a new token.
authRoutes.post('/refresh', async (c) => {
  const header = c.req.header('Authorization');
  if (!header?.startsWith('Bearer ')) return c.json({ error: 'Missing token' }, 401);
  try {
    const payload = await verify(header.slice(7), c.env.JWT_SECRET, 'HS256');
    const db = database(c.env);
    const user = await db.prepare('SELECT id, email FROM users WHERE id = ?').bind(payload.sub).first<{ id: string; email: string }>();
    if (!user) return c.json({ error: 'User not found' }, 401);
    const list = await membershipsFor(db, user.id);
    const active = list[0];
    const token = await issueToken(c.env.JWT_SECRET, user, active?.tenant_id ?? null, active?.role ?? 'user');
    return c.json({ token });
  } catch {
    return c.json({ error: 'Invalid token' }, 401);
  }
});

// Switch tenant: only a real membership can move the session.
authRoutes.post('/switch-tenant', zValidator('json', switchTenantSchema), async (c) => {
  const { tenantId } = c.req.valid('json');
  const header = c.req.header('Authorization');
  if (!header?.startsWith('Bearer ')) return c.json({ error: 'Missing token' }, 401);
  try {
    const payload = await verify(header.slice(7), c.env.JWT_SECRET, 'HS256');
    const db = database(c.env);
    const membership = await db
      .prepare("SELECT m.role, t.name, t.slug FROM memberships m JOIN tenants t ON t.id = m.tenant_id WHERE m.user_id = ? AND m.tenant_id = ? AND m.status = 'active'")
      .bind(payload.sub, tenantId).first<{ role: string; name: string; slug: string }>();
    if (!membership) return c.json({ error: 'Not a member of this tenant' }, 403);
    const token = await issueToken(c.env.JWT_SECRET, { id: String(payload.sub), email: String(payload.email || '') }, tenantId, membership.role);
    return c.json({ token, tenant: { id: tenantId, name: membership.name, slug: membership.slug, role: membership.role } });
  } catch {
    return c.json({ error: 'Failed to switch tenant' }, 500);
  }
});

// Current user from the token plus D1.
authRoutes.get('/me', async (c) => {
  const header = c.req.header('Authorization');
  if (!header?.startsWith('Bearer ')) return c.json({ error: 'Missing token' }, 401);
  try {
    const payload = await verify(header.slice(7), c.env.JWT_SECRET, 'HS256');
    const db = database(c.env);
    const user = await db.prepare('SELECT id, email, first_name, last_name FROM users WHERE id = ?')
      .bind(payload.sub).first<{ id: string; email: string; first_name: string; last_name: string }>();
    if (!user) return c.json({ error: 'User not found' }, 401);
    const list = await membershipsFor(db, user.id);
    return c.json({
      user: {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        tenantId: payload.tenant_id ?? null,
        role: payload.role ?? 'user',
        memberships: publicMemberships(list),
      },
    });
  } catch {
    return c.json({ error: 'Invalid token' }, 401);
  }
});

export { authRoutes };
