import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { getSupabaseClient } from '../lib/supabase';
import { TenantStore } from '../lib/d1';
import { listProspects, pipelineSummary } from '../services/prospect-service';
import type { AppEnv } from '../lib/types';

const prospectRoutes = new Hono<AppEnv>();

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

// List prospects (D1)
prospectRoutes.get('/', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  if (!c.env.WEBAURA_DB) return c.json({ error: 'D1 database is not configured' }, 503);
  try {
    const store = new TenantStore(c.env.WEBAURA_DB, tenantId);
    const prospects = await listProspects(store, {
      status: c.req.query('status') || undefined,
      limit: parseInt(c.req.query('limit') || '50'),
      offset: parseInt(c.req.query('offset') || '0'),
    });
    return c.json({ prospects });
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : 'Could not list prospects' }, 400);
  }
});

// Contacts (D1). Registered before /:id so the static path is not treated as an id.
prospectRoutes.get('/contacts', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const prospectId = c.req.query('prospect_id');
  const sql = 'SELECT ct.*, p.name AS prospect_name, p.company AS prospect_company FROM contacts ct LEFT JOIN prospects p ON p.id = ct.prospect_id AND p.tenant_id = ct.tenant_id WHERE ct.tenant_id = ?';
  const rows = prospectId
    ? await db.prepare(sql + ' AND ct.prospect_id = ? ORDER BY ct.created_at DESC').bind(tenantId, prospectId).all()
    : await db.prepare(sql + ' ORDER BY ct.created_at DESC').bind(tenantId).all();
  return c.json({ contacts: rows.results || [] });
});

prospectRoutes.post('/contacts', zValidator('json', createContactSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const data = c.req.valid('json');
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO contacts (id, tenant_id, prospect_id, first_name, last_name, email, phone, position, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, tenantId, data.prospectId ?? null, data.firstName, data.lastName, data.email ?? null, data.phone ?? null, data.position ?? null, data.notes ?? null)
    .run();
  return c.json({ contact: await db.prepare('SELECT * FROM contacts WHERE id = ? AND tenant_id = ?').bind(id, tenantId).first() }, 201);
});

// Conversations and messages (D1). Registered before /:id.
prospectRoutes.get('/conversations', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const prospectId = c.req.query('prospect_id');
  const sql = 'SELECT cv.*, p.name AS prospect_name, p.company AS prospect_company, ct.first_name AS contact_first_name, ct.last_name AS contact_last_name FROM conversations cv LEFT JOIN prospects p ON p.id = cv.prospect_id AND p.tenant_id = cv.tenant_id LEFT JOIN contacts ct ON ct.id = cv.contact_id AND ct.tenant_id = cv.tenant_id WHERE cv.tenant_id = ?';
  const rows = prospectId
    ? await db.prepare(sql + ' AND cv.prospect_id = ? ORDER BY cv.updated_at DESC').bind(tenantId, prospectId).all()
    : await db.prepare(sql + ' ORDER BY cv.updated_at DESC').bind(tenantId).all();
  return c.json({ conversations: rows.results || [] });
});

prospectRoutes.post('/conversations', zValidator('json', createConversationSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const data = c.req.valid('json');
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO conversations (id, tenant_id, prospect_id, contact_id, channel, subject) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, tenantId, data.prospectId ?? null, data.contactId ?? null, data.channel, data.subject ?? null)
    .run();
  return c.json({ conversation: await db.prepare('SELECT * FROM conversations WHERE id = ? AND tenant_id = ?').bind(id, tenantId).first() }, 201);
});

prospectRoutes.get('/conversations/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const id = c.req.param('id');
  const conversation = await db.prepare('SELECT * FROM conversations WHERE id = ? AND tenant_id = ?').bind(id, tenantId).first();
  if (!conversation) {
    return c.json({ error: 'Conversation not found' }, 404);
  }
  const messages = await db.prepare('SELECT * FROM messages WHERE conversation_id = ? AND tenant_id = ? ORDER BY created_at ASC').bind(id, tenantId).all();
  return c.json({ conversation: { ...conversation, messages: messages.results || [] } });
});

prospectRoutes.post('/messages', zValidator('json', createMessageSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const data = c.req.valid('json');
  const conversation = await db.prepare('SELECT id FROM conversations WHERE id = ? AND tenant_id = ?').bind(data.conversationId, tenantId).first();
  if (!conversation) {
    return c.json({ error: 'Conversation not found' }, 404);
  }
  const id = crypto.randomUUID();
  await db.batch([
    db
      .prepare('INSERT INTO messages (id, tenant_id, conversation_id, type, direction, content, metadata) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(id, tenantId, data.conversationId, data.type, data.direction, data.content, data.metadata ? JSON.stringify(data.metadata) : null),
    db.prepare('UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?').bind(data.conversationId, tenantId),
  ]);
  return c.json({ message: await db.prepare('SELECT * FROM messages WHERE id = ? AND tenant_id = ?').bind(id, tenantId).first() }, 201);
});

// Get prospect (D1)
prospectRoutes.get('/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const id = c.req.param('id');
  const prospect = await db.prepare('SELECT * FROM prospects WHERE id = ? AND tenant_id = ?').bind(id, tenantId).first();
  if (!prospect) {
    return c.json({ error: 'Prospect not found' }, 404);
  }
  const contacts = await db.prepare('SELECT * FROM contacts WHERE prospect_id = ? AND tenant_id = ?').bind(id, tenantId).all();
  const conversations = await db.prepare('SELECT * FROM conversations WHERE prospect_id = ? AND tenant_id = ?').bind(id, tenantId).all();
  const messages = await db
    .prepare('SELECT m.* FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.prospect_id = ? AND m.tenant_id = ?')
    .bind(id, tenantId)
    .all();
  const grouped = new Map<string, unknown[]>();
  for (const message of messages.results || []) {
    const row = message as { conversation_id: string };
    grouped.set(row.conversation_id, [...(grouped.get(row.conversation_id) || []), message]);
  }
  return c.json({
    prospect: {
      ...prospect,
      contacts: contacts.results || [],
      conversations: (conversations.results || []).map((conversation: any) => ({
        ...conversation,
        messages: grouped.get(conversation.id) || [],
      })),
    },
  });
});

// Create prospect (D1)
prospectRoutes.post('/', zValidator('json', createProspectSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const data = c.req.valid('json');
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO prospects (id, tenant_id, name, company, website, industry, source, lead_score, estimated_value, notes, metadata) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(
      id,
      tenantId,
      data.name,
      data.company ?? null,
      data.website || null,
      data.industry ?? null,
      data.source ?? null,
      data.leadScore ?? 0,
      data.estimatedValue ?? null,
      data.notes ?? null,
      data.metadata ? JSON.stringify(data.metadata) : null,
    )
    .run();
  return c.json({ prospect: await db.prepare('SELECT * FROM prospects WHERE id = ? AND tenant_id = ?').bind(id, tenantId).first() }, 201);
});

// Update prospect (D1)
prospectRoutes.patch('/:id', zValidator('json', updateProspectSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const id = c.req.param('id');
  const data = c.req.valid('json');
  const mapping: Record<string, unknown> = {
    name: data.name,
    company: data.company,
    website: data.website,
    industry: data.industry,
    source: data.source,
    status: data.status,
    lead_score: data.leadScore,
    estimated_value: data.estimatedValue,
    notes: data.notes,
    metadata: data.metadata ? JSON.stringify(data.metadata) : undefined,
  };
  const keys = Object.keys(mapping).filter(key => mapping[key] !== undefined);
  if (!keys.length) {
    return c.json({ error: 'No fields to update' }, 400);
  }
  const result = await db
    .prepare(`UPDATE prospects SET ${keys.map(key => `${key} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?`)
    .bind(...keys.map(key => mapping[key]), id, tenantId)
    .run();
  if (!result.meta.changes) {
    return c.json({ error: 'Prospect not found' }, 404);
  }
  return c.json({ prospect: await db.prepare('SELECT * FROM prospects WHERE id = ? AND tenant_id = ?').bind(id, tenantId).first() });
});

// Delete prospect (D1)
prospectRoutes.delete('/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const result = await db.prepare('DELETE FROM prospects WHERE id = ? AND tenant_id = ?').bind(c.req.param('id'), tenantId).run();
  if (!result.meta.changes) {
    return c.json({ error: 'Prospect not found' }, 404);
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

// Sales pipeline summary (D1)
prospectRoutes.get('/pipeline/summary', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  if (!c.env.WEBAURA_DB) return c.json({ error: 'D1 database is not configured' }, 503);
  const store = new TenantStore(c.env.WEBAURA_DB, tenantId);
  return c.json({ summary: await pipelineSummary(store) });
});

export { prospectRoutes };