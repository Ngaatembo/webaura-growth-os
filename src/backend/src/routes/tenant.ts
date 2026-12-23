import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { audit, type Actor } from '../lib/audit';
import { requireCapability, requireTenant, requireUser } from '../lib/auth';
import { dbErrorIncludes, now, type Row } from '../lib/d1';
import { email, required, text, url } from '../lib/fields';
import { AppError, pagination, parseBody } from '../lib/http';
import type { AppEnv } from '../lib/types';
import { currentPeriod, ensureBudgets } from '../services/model-router';
import { createTenantStatements } from './auth';

export const tenantRoutes = new Hono<AppEnv>();

const actor = (c: Context<AppEnv>): Actor => ({ type: 'user', id: c.get('user').id });
const INVITABLE = ['admin', 'manager', 'employee', 'approver'] as const;

// Creating another workspace needs a login but no current workspace.
tenantRoutes.post('/', requireUser, async (c) => {
  const user = c.get('user');
  if (!user.isPlatformAdmin) throw new AppError(403, 'Insufficient permissions');
  const input = await parseBody(
    c,
    z.object({ name: required(255), slug: z.string().min(2).max(60).regex(/^[a-z0-9][a-z0-9-]*$/), business_type: text(100), industry: text(255), website: url }),
  );
  const tenantId = crypto.randomUUID();
  try {
    await c.env.WEBAURA_DB.batch(createTenantStatements(c.env.WEBAURA_DB, tenantId, input, user.id));
  } catch (error) {
    if (dbErrorIncludes(error, 'UNIQUE')) throw new AppError(409, 'That workspace address is taken');
    throw error;
  }
  return c.json({ tenant: await loadTenant(c.env.WEBAURA_DB, tenantId) }, 201);
});

// What this workspace may spend on AI is the platform's decision, not the tenant's.
tenantRoutes.put('/:tenantId/ai-budget', requireUser, async (c) => {
  const user = c.get('user');
  if (!user.isPlatformAdmin) throw new AppError(403, 'Insufficient permissions');
  const tenantId = c.req.param('tenantId');
  const { monthly_usd: usd } = await parseBody(c, z.object({ monthly_usd: z.number().min(0).max(100_000).nullable() }));
  const db = c.env.WEBAURA_DB;
  const micro = usd === null ? null : Math.round(usd * 1_000_000);
  const result = await db.prepare('UPDATE tenants SET ai_monthly_budget_micro_usd = ?, updated_at = ? WHERE id = ?').bind(micro, now(), tenantId).run();
  if (!result.meta.changes) throw new AppError(404, 'Tenant not found');
  await audit(db, tenantId, actor(c), 'tenant.ai_budget_changed', { type: 'tenant', id: tenantId }, { monthly_usd: usd });
  return c.json({ success: true });
});

tenantRoutes.use('*', requireTenant);

const loadTenant = (db: D1Database, id: string) =>
  db.prepare('SELECT id, name, slug, business_type, industry, website, logo_url, created_at, updated_at FROM tenants WHERE id = ?').bind(id).first();

async function loadMembers(db: D1Database, tenantId: string) {
  const { results } = await db
    .prepare(
      `SELECT m.id, m.role, m.status, m.created_at, u.id AS user_id, u.email, u.first_name, u.last_name, u.avatar_url
       FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.tenant_id = ? ORDER BY m.created_at, m.id`,
    )
    .bind(tenantId)
    .all<Row>();
  return results.map(({ user_id, email: address, first_name, last_name, avatar_url, ...member }) => ({
    ...member,
    user: { id: user_id, email: address, first_name, last_name, avatar_url },
  }));
}

tenantRoutes.get('/', async (c) => {
  const { id, store } = c.get('tenant');
  const db = c.env.WEBAURA_DB;
  const [tenant, [businessProfile], members] = await Promise.all([loadTenant(db, id), store.select('business_profiles', { limit: 1 }), loadMembers(db, id)]);
  return c.json({ tenant, businessProfile: businessProfile ?? null, members });
});

tenantRoutes.patch('/', requireCapability('tenant.manage'), async (c) => {
  const { id } = c.get('tenant');
  const input = await parseBody(
    c,
    z.object({ name: required(255).optional(), business_type: required(100).optional(), industry: text(255), website: url, logo_url: url }),
  );
  const entries = Object.entries(input).filter(([, value]) => value !== undefined);
  if (entries.length) {
    // Column names come from the schema above, never from the request.
    await c.env.WEBAURA_DB.prepare(`UPDATE tenants SET ${entries.map(([name]) => `${name} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
      .bind(...entries.map(([, value]) => value), now(), id)
      .run();
    await audit(c.env.WEBAURA_DB, id, actor(c), 'tenant.updated', { type: 'tenant', id }, { fields: entries.map(([name]) => name) });
  }
  return c.json({ tenant: await loadTenant(c.env.WEBAURA_DB, id) });
});

tenantRoutes.get('/members', async (c) => c.json({ members: await loadMembers(c.env.WEBAURA_DB, c.get('tenant').id) }));

tenantRoutes.post('/members', requireCapability('members.manage'), async (c) => {
  const { store, id, role } = c.get('tenant');
  const input = await parseBody(c, z.object({ email, role: z.enum(INVITABLE) }));
  if (input.role === 'admin' && role !== 'owner') throw new AppError(403, 'Only an owner can add an admin');
  const user = await c.env.WEBAURA_DB.prepare('SELECT id FROM users WHERE lower(email) = ?').bind(input.email).first<{ id: string }>();
  if (!user) throw new AppError(404, 'No account uses this email yet. Ask them to register first.');
  let memberId: string;
  try {
    memberId = await store.insert('memberships', { user_id: user.id, role: input.role, status: 'pending' });
  } catch (error) {
    if (dbErrorIncludes(error, 'UNIQUE')) throw new AppError(409, 'Already a member or invited');
    throw error;
  }
  await audit(c.env.WEBAURA_DB, id, actor(c), 'member.invited', { type: 'membership', id: memberId }, { role: input.role });
  return c.json({ member: await store.get('memberships', memberId) }, 201);
});

async function manageableMember(c: Context<AppEnv>, memberId: string): Promise<Row> {
  const { store, role } = c.get('tenant');
  const member = await store.get('memberships', memberId);
  if (!member) throw new AppError(404, 'Member not found');
  if (member.user_id === c.get('user').id) throw new AppError(403, 'You cannot change your own membership');
  if (member.role === 'owner') throw new AppError(403, 'The owner cannot be changed here');
  if (member.role === 'admin' && role !== 'owner') throw new AppError(403, 'Only an owner can change an admin');
  return member;
}

tenantRoutes.patch('/members/:id', requireCapability('members.manage'), async (c) => {
  const { store, id, role } = c.get('tenant');
  const input = await parseBody(c, z.object({ role: z.enum(INVITABLE).optional(), status: z.enum(['active', 'inactive']).optional() }));
  const member = await manageableMember(c, c.req.param('id'));
  if (input.role === 'admin' && role !== 'owner') throw new AppError(403, 'Only an owner can add an admin');
  // Joining is the invited person's decision.
  if (member.status === 'pending' && input.status === 'active') throw new AppError(409, 'The invitation has not been accepted yet');
  if (!(await store.update('memberships', member.id, input, { role: member.role, status: member.status }))) throw new AppError(409, 'The member changed. Reload and try again.');
  await audit(c.env.WEBAURA_DB, id, actor(c), 'member.updated', { type: 'membership', id: member.id }, { from: { role: member.role, status: member.status }, to: input });
  return c.json({ member: await store.get('memberships', member.id) });
});

tenantRoutes.delete('/members/:id', requireCapability('members.manage'), async (c) => {
  const { store, id } = c.get('tenant');
  const member = await manageableMember(c, c.req.param('id'));
  await store.remove('memberships', member.id);
  await audit(c.env.WEBAURA_DB, id, actor(c), 'member.removed', { type: 'membership', id: member.id }, { user_id: member.user_id, role: member.role });
  return c.json({ success: true });
});

tenantRoutes.get('/business-profile', async (c) => {
  const [profile] = await c.get('tenant').store.select('business_profiles', { limit: 1 });
  return c.json({ profile: profile ?? null });
});

const list = z.array(z.string().trim().max(500)).max(50).nullish();

tenantRoutes.post('/business-profile', requireCapability('tenant.manage'), async (c) => {
  const { store, id } = c.get('tenant');
  const input = await parseBody(
    c,
    z.object({
      name: required(255).optional(),
      description: text(5000),
      industry: text(255),
      website: url,
      phone: text(50),
      address: text(500),
      logo_url: url,
      brand_voice: text(2000),
      target_customers: list,
      marketing_goals: list,
    }),
  );
  const [existing] = await store.select('business_profiles', { limit: 1 });
  let profileId = existing?.id;
  if (existing) await store.update('business_profiles', existing.id, input);
  else {
    if (!input.name) throw new AppError(400, 'name: Required', 'VALIDATION');
    profileId = await store.insert('business_profiles', input);
  }
  await audit(c.env.WEBAURA_DB, id, actor(c), 'business_profile.updated', { type: 'business_profile', id: profileId });
  return c.json({ profile: await store.get('business_profiles', profileId) });
});

tenantRoutes.get('/ai-usage', async (c) => {
  const { id } = c.get('tenant');
  const db = c.env.WEBAURA_DB;
  const period = currentPeriod();
  await ensureBudgets(c.env, id, period);
  const [budget, byModel] = await Promise.all([
    db.prepare('SELECT limit_micro_usd, spent_micro_usd, reserved_micro_usd FROM budget_periods WHERE scope = ? AND period = ?').bind(`tenant:${id}`, period).first<Record<string, number>>(),
    db
      .prepare(
        `SELECT provider, model, COUNT(*) AS calls, SUM(status <> 'succeeded') AS failed, SUM(prompt_tokens) AS prompt_tokens, SUM(completion_tokens) AS completion_tokens, SUM(cost_micro_usd) / 1000000.0 AS cost_usd
         FROM model_executions WHERE tenant_id = ? AND period = ? GROUP BY provider, model ORDER BY cost_usd DESC`,
      )
      .bind(id, period)
      .all(),
  ]);
  const usd = (value = 0) => value / 1_000_000;
  return c.json({ period, limit_usd: usd(budget?.limit_micro_usd), spent_usd: usd(budget?.spent_micro_usd), reserved_usd: usd(budget?.reserved_micro_usd), models: byModel.results });
});

tenantRoutes.get('/audit', requireCapability('audit.read'), async (c) => {
  return c.json({ entries: await c.get('tenant').store.select('audit_logs', pagination(c)) });
});
