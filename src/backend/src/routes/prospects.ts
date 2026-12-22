import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { getSupabaseClient } from '../lib/supabase';

const prospectRoutes = new Hono<{ Bindings: { SUPABASE_URL: string; SUPABASE_ANON_KEY: string; SUPABASE_SERVICE_ROLE_KEY: string; JWT_SECRET: string } }>();

// Validation schemas
const createProspectSchema = z.object({
  name: z.string().min(1).max(255),
  company: z.string().optional(),
  website: z.string().url().optional().or(z.literal('')),
  industry: z.string().optional(),
  source: z.string().optional(),
  leadScore: z.number().int().min(0).max(100).optional(),
  estimatedValue: z.number().optional(),
  notes: z.string().optional(),
  metadata: z.record(z.any()).optional(),
});

const updateProspectSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  company: z.string().optional(),
  website: z.string().url().optional().or(z.literal('')),
  industry: z.string().optional(),
  source: z.string().optional(),
  status: z.enum(['new', 'contacted', 'qualified', 'not_interested', 'customer']).optional(),
  leadScore: z.number().int().min(0).max(100).optional(),
  estimatedValue: z.number().optional(),
  notes: z.string().optional(),
  metadata: z.record(z.any()).optional(),
});

const createContactSchema = z.object({
  prospectId: z.string().uuid().optional(),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  position: z.string().optional(),
  notes: z.string().optional(),
});

const createConversationSchema = z.object({
  prospectId: z.string().uuid().optional(),
  contactId: z.string().uuid().optional(),
  channel: z.string(),
  subject: z.string().optional(),
});

const createMessageSchema = z.object({
  conversationId: z.string().uuid(),
  type: z.enum(['inbound', 'outbound']),
  direction: z.enum(['incoming', 'outgoing']),
  content: z.string().min(1),
  metadata: z.record(z.any()).optional(),
});

// List prospects
prospectRoutes.get('/', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const supabase = getSupabaseClient(c.env);
  const status = c.req.query('status');
  const limit = parseInt(c.req.query('limit') || '50');
  const offset = parseInt(c.req.query('offset') || '0');

  let query = supabase
    .from('prospects')
    .select('*, contacts(*)')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (status) {
    query = query.eq('status', status);
  }

  const { data: prospects } = await query;

  return c.json({ prospects });
});

// Get prospect
prospectRoutes.get('/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const id = c.req.param('id');
  const supabase = getSupabaseClient(c.env);

  const { data: prospect } = await supabase
    .from('prospects')
    .select('*, contacts(*), conversations(*, messages(*))')
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .single();

  if (!prospect) {
    return c.json({ error: 'Prospect not found' }, 404);
  }

  return c.json({ prospect });
});

// Create prospect
prospectRoutes.post('/', zValidator('json', createProspectSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const prospectData = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  const { data: prospect, error } = await supabase
    .from('prospects')
    .insert({ ...prospectData, tenant_id: tenantId })
    .select()
    .single();

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ prospect }, 201);
});

// Update prospect
prospectRoutes.patch('/:id', zValidator('json', updateProspectSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const id = c.req.param('id');
  const updates = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  const { data: prospect, error } = await supabase
    .from('prospects')
    .update(updates)
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .select()
    .single();

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ prospect });
});

// Delete prospect
prospectRoutes.delete('/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const id = c.req.param('id');
  const supabase = getSupabaseClient(c.env);

  const { error } = await supabase
    .from('prospects')
    .delete()
    .eq('id', id)
    .eq('tenant_id', tenantId);

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ success: true });
});

// List contacts
prospectRoutes.get('/contacts', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const prospectId = c.req.query('prospect_id');
  const supabase = getSupabaseClient(c.env);

  let query = supabase
    .from('contacts')
    .select('*, prospects(name, company)')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false });

  if (prospectId) {
    query = query.eq('prospect_id', prospectId);
  }

  const { data: contacts } = await query;

  return c.json({ contacts });
});

// Create contact
prospectRoutes.post('/contacts', zValidator('json', createContactSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const contactData = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  const { data: contact, error } = await supabase
    .from('contacts')
    .insert({ ...contactData, tenant_id: tenantId })
    .select()
    .single();

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ contact }, 201);
});

// List conversations
prospectRoutes.get('/conversations', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const prospectId = c.req.query('prospect_id');
  const supabase = getSupabaseClient(c.env);

  let query = supabase
    .from('conversations')
    .select('*, prospects(name, company), contacts(first_name, last_name)')
    .eq('tenant_id', tenantId)
    .order('updated_at', { ascending: false });

  if (prospectId) {
    query = query.eq('prospect_id', prospectId);
  }

  const { data: conversations } = await query;

  return c.json({ conversations });
});

// Create conversation
prospectRoutes.post('/conversations', zValidator('json', createConversationSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const conversationData = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  const { data: conversation, error } = await supabase
    .from('conversations')
    .insert({ ...conversationData, tenant_id: tenantId })
    .select()
    .single();

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ conversation }, 201);
});

// Get conversation with messages
prospectRoutes.get('/conversations/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const id = c.req.param('id');
  const supabase = getSupabaseClient(c.env);

  const { data: conversation } = await supabase
    .from('conversations')
    .select('*, messages(*), prospects(name, company), contacts(first_name, last_name)')
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .single();

  if (!conversation) {
    return c.json({ error: 'Conversation not found' }, 404);
  }

  return c.json({ conversation });
});

// Send message
prospectRoutes.post('/messages', zValidator('json', createMessageSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const messageData = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  // Verify conversation belongs to tenant
  const { data: conversation } = await supabase
    .from('conversations')
    .select('id')
    .eq('id', messageData.conversationId)
    .eq('tenant_id', tenantId)
    .single();

  if (!conversation) {
    return c.json({ error: 'Conversation not found' }, 404);
  }

  const { data: message, error } = await supabase
    .from('messages')
    .insert({ ...messageData, tenant_id: tenantId })
    .select()
    .single();

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  // Update conversation timestamp
  await supabase
    .from('conversations')
    .update({ updated_at: new Date().toISOString() })
    .eq('id', messageData.conversationId);

  return c.json({ message }, 201);
});

// Sales pipeline summary
prospectRoutes.get('/pipeline/summary', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const supabase = getSupabaseClient(c.env);

  const { data: prospects } = await supabase
    .from('prospects')
    .select('status, lead_score, estimated_value')
    .eq('tenant_id', tenantId);

  const summary = {
    new: 0,
    contacted: 0,
    qualified: 0,
    not_interested: 0,
    customer: 0,
    totalValue: 0,
    qualifiedValue: 0,
  };

  prospects?.forEach(p => {
    summary[p.status as keyof typeof summary]++;
    if (p.estimated_value) {
      summary.totalValue += p.estimated_value;
      if (p.status === 'qualified' || p.status === 'customer') {
        summary.qualifiedValue += p.estimated_value;
      }
    }
  });

  return c.json({ summary });
});

export { prospectRoutes };