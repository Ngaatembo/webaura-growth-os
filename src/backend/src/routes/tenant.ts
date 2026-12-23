import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { getSupabaseClient } from '../lib/supabase';
import type { AppEnv } from '../lib/types';

const tenantRoutes = new Hono<AppEnv>();

// Validation schemas
const createTenantSchema = z.object({
  name: z.string().min(1).max(255),
  slug: z.string().min(1).max(100).regex(/^[a-z0-9-]+$/),
  businessType: z.string().optional(),
  industry: z.string().optional(),
  website: z.string().url().optional().or(z.literal('')),
});

const updateTenantSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  businessType: z.string().optional(),
  industry: z.string().optional(),
  website: z.string().url().optional().or(z.literal('')),
  logoUrl: z.string().url().optional().or(z.literal('')),
});

const inviteMemberSchema = z.object({
  email: z.string().email(),
  role: z.enum(['admin', 'manager', 'employee', 'approver']),
});

const updateMemberSchema = z.object({
  role: z.enum(['admin', 'manager', 'employee', 'approver']).optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

const businessProfileSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().optional(),
  industry: z.string().optional(),
  website: z.string().url().optional().or(z.literal('')),
  phone: z.string().optional(),
  address: z.string().optional(),
  brandVoice: z.string().optional(),
  targetCustomers: z.array(z.string()).optional(),
  marketingGoals: z.array(z.string()).optional(),
});

// Get current tenant (D1)
tenantRoutes.get('/', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }

  const tenant = await db.prepare('SELECT * FROM tenants WHERE id = ?').bind(tenantId).first();
  if (!tenant) {
    return c.json({ error: 'Tenant not found' }, 404);
  }

  const businessProfile = await db.prepare('SELECT * FROM business_profiles WHERE tenant_id = ?').bind(tenantId).first();
  const memberships = await db
    .prepare('SELECT m.id, m.role, m.status, u.id AS user_id, u.email, u.first_name, u.last_name, u.avatar_url FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.tenant_id = ? AND m.status = ?')
    .bind(tenantId, 'active')
    .all();

  return c.json({
    tenant,
    businessProfile,
    members: (memberships.results || []).map((m: any) => ({
      id: m.id,
      role: m.role,
      status: m.status,
      user: { id: m.user_id, email: m.email, first_name: m.first_name, last_name: m.last_name, avatar_url: m.avatar_url },
    })),
  });
});

// Create new tenant (platform admin only, D1)
tenantRoutes.post('/', zValidator('json', createTenantSchema), async (c) => {
  const payload = c.get('jwtPayload');
  if (payload?.role !== 'platform_admin' && payload?.role !== 'owner') {
    return c.json({ error: 'Unauthorized' }, 403);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const { name, slug, businessType, industry, website } = c.req.valid('json');
  if (await db.prepare('SELECT id FROM tenants WHERE slug = ?').bind(slug).first()) {
    return c.json({ error: 'Slug already taken' }, 400);
  }
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO tenants (id, name, slug, business_type, industry, website) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, name, slug, businessType || 'other', industry ?? null, website || null)
    .run();
  return c.json({ tenant: await db.prepare('SELECT * FROM tenants WHERE id = ?').bind(id).first() }, 201);
});

// Update tenant (D1)
tenantRoutes.patch('/', zValidator('json', updateTenantSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const updates = c.req.valid('json');
  const mapping: Record<string, unknown> = {
    name: updates.name,
    business_type: updates.businessType,
    industry: updates.industry,
    website: updates.website,
  };
  const keys = Object.keys(mapping).filter(key => mapping[key] !== undefined);
  if (!keys.length) {
    return c.json({ error: 'No fields to update' }, 400);
  }
  const result = await db
    .prepare(`UPDATE tenants SET ${keys.map(key => `${key} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
    .bind(...keys.map(key => mapping[key]), tenantId)
    .run();
  if (!result.meta.changes) {
    return c.json({ error: 'Tenant not found' }, 404);
  }
  return c.json({ tenant: await db.prepare('SELECT * FROM tenants WHERE id = ?').bind(tenantId).first() });
});

// Invite member (D1)
tenantRoutes.post('/members', zValidator('json', inviteMemberSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  const userRole = c.get('jwtPayload')?.role;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  if (!userRole || !['owner', 'admin'].includes(userRole)) {
    return c.json({ error: 'Insufficient permissions' }, 403);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }

  const { email, role } = c.req.valid('json');
  const user = await db
    .prepare('SELECT id, email, first_name, last_name, avatar_url FROM users WHERE email = ?')
    .bind(email)
    .first<{ id: string; email: string; first_name: string; last_name: string; avatar_url: string | null }>();
  if (!user) {
    return c.json({ error: 'User not found' }, 404);
  }
  if (await db.prepare('SELECT id FROM memberships WHERE tenant_id = ? AND user_id = ?').bind(tenantId, user.id).first()) {
    return c.json({ error: 'User is already a member' }, 400);
  }

  const membershipId = crypto.randomUUID();
  await db
    .prepare("INSERT INTO memberships (id, tenant_id, user_id, role, status) VALUES (?, ?, ?, ?, 'pending')")
    .bind(membershipId, tenantId, user.id, role)
    .run();
  return c.json({ membership: { id: membershipId, role, status: 'pending', user } }, 201);
});

// List members (D1)
tenantRoutes.get('/members', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }

  const memberships = await db
    .prepare('SELECT m.id, m.role, m.status, u.id AS user_id, u.email, u.first_name, u.last_name, u.avatar_url FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.tenant_id = ?')
    .bind(tenantId)
    .all();

  return c.json({
    members: (memberships.results || []).map((m: any) => ({
      id: m.id,
      role: m.role,
      status: m.status,
      user: { id: m.user_id, email: m.email, first_name: m.first_name, last_name: m.last_name, avatar_url: m.avatar_url },
    })),
  });
});

// Update member (D1)
tenantRoutes.patch('/members/:memberId', zValidator('json', updateMemberSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  const userRole = c.get('jwtPayload')?.role;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  if (!userRole || !['owner', 'admin'].includes(userRole)) {
    return c.json({ error: 'Insufficient permissions' }, 403);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }

  const memberId = c.req.param('memberId');
  const updates = c.req.valid('json');
  const keys = (['role', 'status'] as const).filter(key => updates[key] !== undefined);
  if (!keys.length) {
    return c.json({ error: 'No fields to update' }, 400);
  }
  const result = await db
    .prepare(`UPDATE memberships SET ${keys.map(key => `${key} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?`)
    .bind(...keys.map(key => updates[key]), memberId, tenantId)
    .run();
  if (!result.meta.changes) {
    return c.json({ error: 'Member not found' }, 404);
  }
  const membership = await db
    .prepare('SELECT m.id, m.role, m.status, u.id AS user_id, u.email, u.first_name, u.last_name, u.avatar_url FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.id = ? AND m.tenant_id = ?')
    .bind(memberId, tenantId)
    .first();
  return c.json({ membership });
});

// Remove member (D1)
tenantRoutes.delete('/members/:memberId', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  const userId = c.get('jwtPayload')?.sub;
  const userRole = c.get('jwtPayload')?.role;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  if (!userRole || !['owner', 'admin'].includes(userRole)) {
    return c.json({ error: 'Insufficient permissions' }, 403);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }

  const memberId = c.req.param('memberId');
  const membership = await db
    .prepare('SELECT user_id, role FROM memberships WHERE id = ? AND tenant_id = ?')
    .bind(memberId, tenantId)
    .first<{ user_id: string; role: string }>();
  if (!membership) {
    return c.json({ error: 'Member not found' }, 404);
  }
  if (membership.user_id === userId && membership.role === 'owner') {
    return c.json({ error: 'Cannot remove yourself as owner' }, 400);
  }
  await db.prepare('DELETE FROM memberships WHERE id = ? AND tenant_id = ?').bind(memberId, tenantId).run();
  return c.json({ success: true });
});

// Business profile (D1)
tenantRoutes.get('/business-profile', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const profile = await db.prepare('SELECT * FROM business_profiles WHERE tenant_id = ?').bind(tenantId).first();
  return c.json({ profile });
});

tenantRoutes.post('/business-profile', zValidator('json', businessProfileSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const data = c.req.valid('json');
  const values: Record<string, string | null> = {
    name: data.name,
    description: data.description ?? null,
    industry: data.industry ?? null,
    website: data.website || null,
    phone: data.phone ?? null,
    address: data.address ?? null,
    brand_voice: data.brandVoice ?? null,
    target_customers: data.targetCustomers ? JSON.stringify(data.targetCustomers) : null,
    marketing_goals: data.marketingGoals ? JSON.stringify(data.marketingGoals) : null,
  };
  const keys = Object.keys(values);
  const existing = await db.prepare('SELECT id FROM business_profiles WHERE tenant_id = ?').bind(tenantId).first<{ id: string }>();
  if (existing) {
    await db
      .prepare(`UPDATE business_profiles SET ${keys.map(key => `${key} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?`)
      .bind(...Object.values(values), existing.id, tenantId)
      .run();
  } else {
    await db
      .prepare(`INSERT INTO business_profiles (id, tenant_id, ${keys.join(', ')}) VALUES (?, ?, ${keys.map(() => '?').join(', ')})`)
      .bind(crypto.randomUUID(), tenantId, ...Object.values(values))
      .run();
  }
  const profile = await db.prepare('SELECT * FROM business_profiles WHERE tenant_id = ?').bind(tenantId).first();
  return c.json({ profile });
});

export { tenantRoutes };