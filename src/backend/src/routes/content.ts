import { Hono } from 'hono';
import { z } from 'zod';
import { audit } from '../lib/audit';
import { requireCapability, requireTenant } from '../lib/auth';
import type { Row, TenantStore } from '../lib/d1';
import { date, optionalId, required, text } from '../lib/fields';
import { AppError, filterParam, pagination, parseBody } from '../lib/http';
import type { AppEnv } from '../lib/types';

export const contentRoutes = new Hono<AppEnv>();
contentRoutes.use('*', requireTenant);

const campaignFields = { description: text(5000), start_date: date, end_date: date, goals: z.array(z.string().max(500)).max(50).nullish() };
const itemFields = { campaign_id: optionalId, content: text(50_000), scheduled_at: date };
const contentType = z.enum(['post', 'article', 'video', 'image', 'ad']);

async function assertCampaign(store: TenantStore, id: string | null | undefined): Promise<void> {
  if (id && !(await store.get('content_campaigns', id))) throw new AppError(404, 'Campaign not found');
}

async function withCampaign(store: TenantStore, items: Row[]): Promise<Row[]> {
  const ids = [...new Set(items.map((item) => item.campaign_id).filter(Boolean))];
  const campaigns = ids.length ? await store.select('content_campaigns', { where: { id: { op: 'in', value: ids } } }) : [];
  return items.map((item) => {
    const campaign = campaigns.find((row) => row.id === item.campaign_id);
    return { ...item, campaign: campaign ? { id: campaign.id, name: campaign.name } : null };
  });
}

async function item(store: TenantStore, id: string): Promise<Row> {
  const found = await store.get('content_items', id);
  if (!found) throw new AppError(404, 'Content item not found');
  return (await withCampaign(store, [found]))[0];
}

contentRoutes.get('/campaigns', async (c) => {
  return c.json({ campaigns: await c.get('tenant').store.select('content_campaigns', { ...pagination(c), where: { status: filterParam(c, 'status') } }) });
});

contentRoutes.post('/campaigns', requireCapability('content.write'), async (c) => {
  const { store } = c.get('tenant');
  const input = await parseBody(c, z.object({ name: required(255), ...campaignFields }));
  const id = await store.insert('content_campaigns', input);
  return c.json({ campaign: await store.get('content_campaigns', id) }, 201);
});

contentRoutes.get('/campaigns/:id', async (c) => {
  const { store } = c.get('tenant');
  const campaign = await store.get('content_campaigns', c.req.param('id'));
  if (!campaign) throw new AppError(404, 'Campaign not found');
  return c.json({ campaign: { ...campaign, content_items: await store.select('content_items', { where: { campaign_id: campaign.id }, limit: 500 }) } });
});

contentRoutes.patch('/campaigns/:id', requireCapability('content.write'), async (c) => {
  const { store } = c.get('tenant');
  const input = await parseBody(c, z.object({ name: required(255).optional(), status: z.enum(['draft', 'active', 'completed', 'archived']).optional(), ...campaignFields }));
  if (!(await store.update('content_campaigns', c.req.param('id'), input))) throw new AppError(404, 'Campaign not found');
  return c.json({ campaign: await store.get('content_campaigns', c.req.param('id')) });
});

contentRoutes.delete('/campaigns/:id', requireCapability('crm.delete'), async (c) => {
  if (!(await c.get('tenant').store.remove('content_campaigns', c.req.param('id')))) throw new AppError(404, 'Campaign not found');
  return c.json({ success: true });
});

contentRoutes.get('/items', async (c) => {
  const { store } = c.get('tenant');
  const where = { status: filterParam(c, 'status'), platform: filterParam(c, 'platform'), campaign_id: filterParam(c, 'campaignId') ?? filterParam(c, 'campaign_id') };
  return c.json({ items: await withCampaign(store, await store.select('content_items', { ...pagination(c), where })) });
});

// Status is never taken from the request: approval is its own, permissioned step,
// and nothing here publishes, so nothing here may claim "published".
contentRoutes.post('/items', requireCapability('content.write'), async (c) => {
  const { store } = c.get('tenant');
  const input = await parseBody(c, z.object({ title: required(255), content_type: contentType, platform: required(50), ...itemFields }));
  await assertCampaign(store, input.campaign_id);
  const id = await store.insert('content_items', { ...input, status: 'draft' });
  return c.json({ item: await item(store, id) }, 201);
});

contentRoutes.get('/items/:id', async (c) => c.json({ item: await item(c.get('tenant').store, c.req.param('id')) }));

contentRoutes.patch('/items/:id', requireCapability('content.write'), async (c) => {
  const { store } = c.get('tenant');
  const input = await parseBody(c, z.object({ title: required(255).optional(), content_type: contentType.optional(), platform: required(50).optional(), ...itemFields }));
  const current = await item(store, c.req.param('id'));
  if (current.status === 'published') throw new AppError(409, 'Published content cannot be edited');
  await assertCampaign(store, input.campaign_id);
  // Whatever was approved is no longer what is stored, so it needs approval again.
  const changed = Object.entries(input).some(([key, value]) => value !== undefined && value !== current[key]);
  if (changed && !(await store.update('content_items', current.id, { ...input, status: 'draft' }, { status: current.status }))) throw new AppError(409, 'The item changed. Reload and try again.');
  return c.json({ item: await item(store, current.id) });
});

contentRoutes.delete('/items/:id', requireCapability('content.write'), async (c) => {
  if (!(await c.get('tenant').store.remove('content_items', c.req.param('id')))) throw new AppError(404, 'Content item not found');
  return c.json({ success: true });
});

contentRoutes.post('/items/:id/approve', requireCapability('approve'), async (c) => {
  const { store, id: tenantId } = c.get('tenant');
  const current = await item(store, c.req.param('id'));
  if (!(await store.update('content_items', current.id, { status: 'approved' }, { status: 'draft', updated_at: current.updated_at }))) throw new AppError(409, `Only an unchanged draft can be approved (now ${current.status})`);
  await audit(c.env.WEBAURA_DB, tenantId, { type: 'user', id: c.get('user').id }, 'content.approved', { type: 'content_item', id: current.id });
  return c.json({ item: await item(store, current.id) });
});

// Puts an approved item on the calendar. Publishing is not implemented yet.
contentRoutes.post('/items/:id/schedule', requireCapability('approve'), async (c) => {
  const { store, id: tenantId } = c.get('tenant');
  const { scheduled_at: scheduledAt } = await parseBody(c, z.object({ scheduled_at: date }));
  if (!scheduledAt || Date.parse(scheduledAt) <= Date.now()) throw new AppError(400, 'scheduled_at: must be in the future', 'VALIDATION');
  const current = await item(store, c.req.param('id'));
  if (!['approved', 'scheduled'].includes(current.status)) throw new AppError(409, 'Approve the item before scheduling it');
  if (!(await store.update('content_items', current.id, { status: 'scheduled', scheduled_at: scheduledAt }, { status: current.status }))) throw new AppError(409, 'The item changed. Reload and try again.');
  await audit(c.env.WEBAURA_DB, tenantId, { type: 'user', id: c.get('user').id }, 'content.scheduled', { type: 'content_item', id: current.id }, { scheduled_at: scheduledAt });
  return c.json({ item: await item(store, current.id) });
});

contentRoutes.get('/calendar', async (c) => {
  const { store } = c.get('tenant');
  const bound = (name: string, fallback: number) => {
    const value = Date.parse(c.req.query(name) ?? '');
    return new Date(Number.isNaN(value) ? fallback : value).toISOString();
  };
  const start = bound('start', Date.now());
  const end = bound('end', Date.parse(start) + 30 * 86_400_000);
  const rows = await store.select('content_items', { where: { scheduled_at: { op: '>=', value: start } }, orderBy: 'scheduled_at', direction: 'asc', limit: 500 });
  return c.json({ items: await withCampaign(store, rows.filter((row) => row.scheduled_at <= end)) });
});
