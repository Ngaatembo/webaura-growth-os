import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import type { AppEnv } from '../lib/types';

const contentRoutes = new Hono<AppEnv>();

// Validation schemas
const createCampaignSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().optional(),
  startDate: z.string().datetime().optional(),
  endDate: z.string().datetime().optional(),
  goals: z.array(z.string()).optional(),
});

const updateCampaignSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().optional(),
  status: z.enum(['draft', 'active', 'completed', 'archived']).optional(),
  startDate: z.string().datetime().optional(),
  endDate: z.string().datetime().optional(),
  goals: z.array(z.string()).optional(),
});

const createContentItemSchema = z.object({
  campaignId: z.string().uuid().optional(),
  title: z.string().min(1).max(255),
  content: z.string().optional(),
  contentType: z.enum(['post', 'article', 'video', 'image', 'ad']),
  platform: z.string(),
  status: z.enum(['draft', 'approved', 'published', 'scheduled', 'failed']).optional(),
  scheduledAt: z.string().datetime().optional(),
});

const updateContentItemSchema = z.object({
  title: z.string().min(1).max(255).optional(),
  content: z.string().optional(),
  contentType: z.enum(['post', 'article', 'video', 'image', 'ad']).optional(),
  platform: z.string().optional(),
  status: z.enum(['draft', 'approved', 'published', 'scheduled', 'failed']).optional(),
  scheduledAt: z.string().datetime().optional(),
});

function dbOf(c: { env: AppEnv['Bindings'] }) {
  return c.env.WEBAURA_DB || null;
}

function itemShape(row: Record<string, unknown>) {
  const { campaign_name, ...item } = row;
  return { ...item, content_campaigns: campaign_name ? { name: campaign_name } : null };
}

// ---------------------------------------------------------------- campaigns

contentRoutes.get('/campaigns', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) return c.json({ error: 'No tenant context' }, 400);
  const db = dbOf(c);
  if (!db) return c.json({ error: 'D1 database is not configured' }, 503);
  const status = c.req.query('status');
  const limit = Math.min(Math.max(parseInt(c.req.query('limit') || '50'), 1), 100);
  const offset = Math.max(parseInt(c.req.query('offset') || '0'), 0);
  const rows = status
    ? await db.prepare('SELECT * FROM content_campaigns WHERE tenant_id = ? AND status = ? ORDER BY created_at DESC LIMIT ? OFFSET ?').bind(tenantId, status, limit, offset).all()
    : await db.prepare('SELECT * FROM content_campaigns WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?').bind(tenantId, limit, offset).all();
  return c.json({ campaigns: rows.results || [] });
});

contentRoutes.post('/campaigns', zValidator('json', createCampaignSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) return c.json({ error: 'No tenant context' }, 400);
  const db = dbOf(c);
  if (!db) return c.json({ error: 'D1 database is not configured' }, 503);
  const data = c.req.valid('json');
  const id = crypto.randomUUID();
  await db.prepare('INSERT INTO content_campaigns (id, tenant_id, name, description, start_date, end_date, goals) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, tenantId, data.name, data.description ?? null, data.startDate ?? null, data.endDate ?? null, data.goals ? JSON.stringify(data.goals) : null).run();
  return c.json({ campaign: await db.prepare('SELECT * FROM content_campaigns WHERE id = ? AND tenant_id = ?').bind(id, tenantId).first() }, 201);
});

contentRoutes.get('/campaigns/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) return c.json({ error: 'No tenant context' }, 400);
  const db = dbOf(c);
  if (!db) return c.json({ error: 'D1 database is not configured' }, 503);
  const campaign = await db.prepare('SELECT * FROM content_campaigns WHERE id = ? AND tenant_id = ?').bind(c.req.param('id'), tenantId).first();
  if (!campaign) return c.json({ error: 'Campaign not found' }, 404);
  const items = await db.prepare('SELECT * FROM content_items WHERE campaign_id = ? AND tenant_id = ? ORDER BY created_at ASC').bind(c.req.param('id'), tenantId).all();
  return c.json({ campaign: { ...campaign, content_items: items.results || [] } });
});

contentRoutes.patch('/campaigns/:id', zValidator('json', updateCampaignSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) return c.json({ error: 'No tenant context' }, 400);
  const db = dbOf(c);
  if (!db) return c.json({ error: 'D1 database is not configured' }, 503);
  const data = c.req.valid('json');
  const mapping: Record<string, unknown> = {
    name: data.name, description: data.description, status: data.status,
    start_date: data.startDate, end_date: data.endDate,
    goals: data.goals ? JSON.stringify(data.goals) : undefined,
  };
  const keys = Object.keys(mapping).filter(key => mapping[key] !== undefined);
  if (!keys.length) return c.json({ error: 'No fields to update' }, 400);
  const result = await db.prepare(`UPDATE content_campaigns SET ${keys.map(key => `${key} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?`)
    .bind(...keys.map(key => mapping[key]), c.req.param('id'), tenantId).run();
  if (!result.meta.changes) return c.json({ error: 'Campaign not found' }, 404);
  return c.json({ campaign: await db.prepare('SELECT * FROM content_campaigns WHERE id = ? AND tenant_id = ?').bind(c.req.param('id'), tenantId).first() });
});

contentRoutes.delete('/campaigns/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) return c.json({ error: 'No tenant context' }, 400);
  const db = dbOf(c);
  if (!db) return c.json({ error: 'D1 database is not configured' }, 503);
  const result = await db.prepare('DELETE FROM content_campaigns WHERE id = ? AND tenant_id = ?').bind(c.req.param('id'), tenantId).run();
  if (!result.meta.changes) return c.json({ error: 'Campaign not found' }, 404);
  return c.json({ success: true });
});

// ---------------------------------------------------------------- items

contentRoutes.get('/items', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) return c.json({ error: 'No tenant context' }, 400);
  const db = dbOf(c);
  if (!db) return c.json({ error: 'D1 database is not configured' }, 503);
  const conditions: string[] = [];
  const values: unknown[] = [tenantId];
  for (const [query, column] of [['campaign_id', 'i.campaign_id'], ['status', 'i.status'], ['platform', 'i.platform']] as const) {
    const value = c.req.query(query);
    if (value) { conditions.push(`${column} = ?`); values.push(value); }
  }
  const limit = Math.min(Math.max(parseInt(c.req.query('limit') || '50'), 1), 100);
  const offset = Math.max(parseInt(c.req.query('offset') || '0'), 0);
  values.push(limit, offset);
  const rows = await db.prepare(`SELECT i.*, c.name AS campaign_name FROM content_items i LEFT JOIN content_campaigns c ON c.id = i.campaign_id AND c.tenant_id = i.tenant_id WHERE i.tenant_id = ?${conditions.length ? ' AND ' + conditions.join(' AND ') : ''} ORDER BY i.created_at DESC LIMIT ? OFFSET ?`).bind(...values).all();
  return c.json({ items: (rows.results || []).map(itemShape) });
});

contentRoutes.post('/items', zValidator('json', createContentItemSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) return c.json({ error: 'No tenant context' }, 400);
  const db = dbOf(c);
  if (!db) return c.json({ error: 'D1 database is not configured' }, 503);
  const data = c.req.valid('json');
  const id = crypto.randomUUID();
  await db.prepare('INSERT INTO content_items (id, tenant_id, campaign_id, title, content, content_type, platform, status, scheduled_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, tenantId, data.campaignId ?? null, data.title, data.content ?? null, data.contentType, data.platform, data.status || 'draft', data.scheduledAt ?? null).run();
  return c.json({ item: itemShape(await db.prepare('SELECT * FROM content_items WHERE id = ? AND tenant_id = ?').bind(id, tenantId).first() as Record<string, unknown>) }, 201);
});

contentRoutes.get('/items/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) return c.json({ error: 'No tenant context' }, 400);
  const db = dbOf(c);
  if (!db) return c.json({ error: 'D1 database is not configured' }, 503);
  const row = await db.prepare('SELECT i.*, c.name AS campaign_name FROM content_items i LEFT JOIN content_campaigns c ON c.id = i.campaign_id AND c.tenant_id = i.tenant_id WHERE i.id = ? AND i.tenant_id = ?').bind(c.req.param('id'), tenantId).first();
  if (!row) return c.json({ error: 'Content item not found' }, 404);
  return c.json({ item: itemShape(row as Record<string, unknown>) });
});

contentRoutes.patch('/items/:id', zValidator('json', updateContentItemSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) return c.json({ error: 'No tenant context' }, 400);
  const db = dbOf(c);
  if (!db) return c.json({ error: 'D1 database is not configured' }, 503);
  const data = c.req.valid('json');
  const mapping: Record<string, unknown> = {
    title: data.title, content: data.content, content_type: data.contentType,
    platform: data.platform, status: data.status, scheduled_at: data.scheduledAt,
  };
  const keys = Object.keys(mapping).filter(key => mapping[key] !== undefined);
  if (!keys.length) return c.json({ error: 'No fields to update' }, 400);
  if (data.status === 'published') { mapping.published_at = new Date().toISOString(); keys.push('published_at'); }
  const result = await db.prepare(`UPDATE content_items SET ${keys.map(key => `${key} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?`)
    .bind(...keys.map(key => mapping[key]), c.req.param('id'), tenantId).run();
  if (!result.meta.changes) return c.json({ error: 'Content item not found' }, 404);
  return c.json({ item: await db.prepare('SELECT * FROM content_items WHERE id = ? AND tenant_id = ?').bind(c.req.param('id'), tenantId).first() });
});

contentRoutes.delete('/items/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) return c.json({ error: 'No tenant context' }, 400);
  const db = dbOf(c);
  if (!db) return c.json({ error: 'D1 database is not configured' }, 503);
  const result = await db.prepare('DELETE FROM content_items WHERE id = ? AND tenant_id = ?').bind(c.req.param('id'), tenantId).run();
  if (!result.meta.changes) return c.json({ error: 'Content item not found' }, 404);
  return c.json({ success: true });
});

contentRoutes.post('/items/:id/approve', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) return c.json({ error: 'No tenant context' }, 400);
  const db = dbOf(c);
  if (!db) return c.json({ error: 'D1 database is not configured' }, 503);
  const result = await db.prepare("UPDATE content_items SET status = 'approved', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?").bind(c.req.param('id'), tenantId).run();
  if (!result.meta.changes) return c.json({ error: 'Content item not found' }, 404);
  return c.json({ item: await db.prepare('SELECT * FROM content_items WHERE id = ? AND tenant_id = ?').bind(c.req.param('id'), tenantId).first() });
});

contentRoutes.post('/items/:id/schedule', zValidator('json', z.object({ scheduledAt: z.string().datetime() })), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) return c.json({ error: 'No tenant context' }, 400);
  const db = dbOf(c);
  if (!db) return c.json({ error: 'D1 database is not configured' }, 503);
  const { scheduledAt } = c.req.valid('json');
  const result = await db.prepare("UPDATE content_items SET status = 'scheduled', scheduled_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?").bind(scheduledAt, c.req.param('id'), tenantId).run();
  if (!result.meta.changes) return c.json({ error: 'Content item not found' }, 404);
  return c.json({ item: await db.prepare('SELECT * FROM content_items WHERE id = ? AND tenant_id = ?').bind(c.req.param('id'), tenantId).first() });
});

// ---------------------------------------------------------------- calendar

contentRoutes.get('/calendar', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) return c.json({ error: 'No tenant context' }, 400);
  const db = dbOf(c);
  if (!db) return c.json({ error: 'D1 database is not configured' }, 503);
  const startDate = c.req.query('start_date');
  const endDate = c.req.query('end_date');
  const conditions: string[] = ["i.tenant_id = ?", "i.status IN ('scheduled','published')"];
  const values: unknown[] = [tenantId];
  if (startDate) { conditions.push('datetime(i.scheduled_at) >= datetime(?)'); values.push(startDate); }
  if (endDate) { conditions.push('datetime(i.scheduled_at) <= datetime(?)'); values.push(endDate); }
  const rows = await db.prepare(`SELECT i.*, c.name AS campaign_name FROM content_items i LEFT JOIN content_campaigns c ON c.id = i.campaign_id AND c.tenant_id = i.tenant_id WHERE ${conditions.join(' AND ')} ORDER BY i.scheduled_at ASC`).bind(...values).all();
  const calendar: Record<string, unknown[]> = {};
  for (const row of rows.results || []) {
    const item = row as Record<string, unknown>;
    const date = typeof item.scheduled_at === 'string' ? String(item.scheduled_at).split('T')[0] : 'unscheduled';
    (calendar[date] ||= []).push(itemShape(item));
  }
  return c.json({ calendar });
});

export { contentRoutes };
