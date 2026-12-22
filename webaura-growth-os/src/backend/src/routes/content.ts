import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { getSupabaseClient } from '../lib/supabase';

const contentRoutes = new Hono<{ Bindings: { SUPABASE_URL: string; SUPABASE_ANON_KEY: string; SUPABASE_SERVICE_ROLE_KEY: string; JWT_SECRET: string } }>();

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

// Campaigns
contentRoutes.get('/campaigns', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const supabase = getSupabaseClient(c.env);
  const status = c.req.query('status');
  const limit = parseInt(c.req.query('limit') || '50');
  const offset = parseInt(c.req.query('offset') || '0');

  let query = supabase
    .from('content_campaigns')
    .select('*')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (status) {
    query = query.eq('status', status);
  }

  const { data: campaigns } = await query;

  return c.json({ campaigns });
});

contentRoutes.post('/campaigns', zValidator('json', createCampaignSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const campaignData = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  const { data: campaign, error } = await supabase
    .from('content_campaigns')
    .insert({ ...campaignData, tenant_id: tenantId })
    .select()
    .single();

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ campaign }, 201);
});

contentRoutes.get('/campaigns/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const id = c.req.param('id');
  const supabase = getSupabaseClient(c.env);

  const { data: campaign } = await supabase
    .from('content_campaigns')
    .select('*, content_items(*)')
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .single();

  if (!campaign) {
    return c.json({ error: 'Campaign not found' }, 404);
  }

  return c.json({ campaign });
});

contentRoutes.patch('/campaigns/:id', zValidator('json', updateCampaignSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const id = c.req.param('id');
  const updates = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  const { data: campaign, error } = await supabase
    .from('content_campaigns')
    .update(updates)
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .select()
    .single();

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ campaign });
});

contentRoutes.delete('/campaigns/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const id = c.req.param('id');
  const supabase = getSupabaseClient(c.env);

  const { error } = await supabase
    .from('content_campaigns')
    .delete()
    .eq('id', id)
    .eq('tenant_id', tenantId);

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ success: true });
});

// Content items
contentRoutes.get('/items', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const campaignId = c.req.query('campaign_id');
  const status = c.req.query('status');
  const platform = c.req.query('platform');
  const limit = parseInt(c.req.query('limit') || '50');
  const offset = parseInt(c.req.query('offset') || '0');

  const supabase = getSupabaseClient(c.env);

  let query = supabase
    .from('content_items')
    .select('*, content_campaigns(name)')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (campaignId) {
    query = query.eq('campaign_id', campaignId);
  }
  if (status) {
    query = query.eq('status', status);
  }
  if (platform) {
    query = query.eq('platform', platform);
  }

  const { data: items } = await query;

  return c.json({ items });
});

contentRoutes.post('/items', zValidator('json', createContentItemSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const itemData = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  const { data: item, error } = await supabase
    .from('content_items')
    .insert({ ...itemData, tenant_id: tenantId, status: itemData.status || 'draft' })
    .select()
    .single();

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ item }, 201);
});

contentRoutes.get('/items/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const id = c.req.param('id');
  const supabase = getSupabaseClient(c.env);

  const { data: item } = await supabase
    .from('content_items')
    .select('*, content_campaigns(name)')
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .single();

  if (!item) {
    return c.json({ error: 'Content item not found' }, 404);
  }

  return c.json({ item });
});

contentRoutes.patch('/items/:id', zValidator('json', updateContentItemSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const id = c.req.param('id');
  const updates = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  const { data: item, error } = await supabase
    .from('content_items')
    .update(updates)
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .select()
    .single();

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  // If status changed to published, set published_at
  if (updates.status === 'published') {
    await supabase
      .from('content_items')
      .update({ published_at: new Date().toISOString() })
      .eq('id', id);
  }

  return c.json({ item });
});

contentRoutes.delete('/items/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const id = c.req.param('id');
  const supabase = getSupabaseClient(c.env);

  const { error } = await supabase
    .from('content_items')
    .delete()
    .eq('id', id)
    .eq('tenant_id', tenantId);

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ success: true });
});

// Approve content
contentRoutes.post('/items/:id/approve', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const id = c.req.param('id');
  const supabase = getSupabaseClient(c.env);

  const { data: item, error } = await supabase
    .from('content_items')
    .update({ status: 'approved' })
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .select()
    .single();

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ item });
});

// Schedule content
contentRoutes.post('/items/:id/schedule', zValidator('json', z.object({
  scheduledAt: z.string().datetime(),
})), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const id = c.req.param('id');
  const { scheduledAt } = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  const { data: item, error } = await supabase
    .from('content_items')
    .update({ status: 'scheduled', scheduled_at: scheduledAt })
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .select()
    .single();

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ item });
});

// Content calendar view
contentRoutes.get('/calendar', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const startDate = c.req.query('start_date');
  const endDate = c.req.query('end_date');
  const supabase = getSupabaseClient(c.env);

  let query = supabase
    .from('content_items')
    .select('*, content_campaigns(name)')
    .eq('tenant_id', tenantId)
    .in('status', ['scheduled', 'published'])
    .order('scheduled_at', { ascending: true });

  if (startDate) {
    query = query.gte('scheduled_at', startDate);
  }
  if (endDate) {
    query = query.lte('scheduled_at', endDate);
  }

  const { data: items } = await query;

  // Group by date
  const calendar: Record<string, any[]> = {};
  items?.forEach(item => {
    const date = item.scheduled_at ? item.scheduled_at.split('T')[0] : 'unscheduled';
    if (!calendar[date]) calendar[date] = [];
    calendar[date].push(item);
  });

  return c.json({ calendar });
});

export { contentRoutes };