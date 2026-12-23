import { Hono } from 'hono';
import { z } from 'zod';
import { audit } from '../lib/audit';
import { requireCapability, requireTenant } from '../lib/auth';
import { dbErrorIncludes, now, type Row, type TenantStore } from '../lib/d1';
import { jsonObject, money, optionalEmail, optionalId, id as idField, phone, required, text, url } from '../lib/fields';
import { AppError, filterParam, pagination, parseBody } from '../lib/http';
import { summarizeProspects } from '../lib/pipeline';
import type { AppEnv } from '../lib/types';

export const prospectRoutes = new Hono<AppEnv>();
prospectRoutes.use('*', requireTenant);

const STATUSES = ['new', 'contacted', 'qualified', 'not_interested', 'customer'] as const;
const prospectFields = {
  company: text(255),
  website: url,
  industry: text(255),
  source: text(255),
  status: z.enum(STATUSES).optional(),
  lead_score: z.coerce.number().int().min(0).max(100).optional(),
  estimated_value: money,
  notes: text(10_000),
  metadata: jsonObject.optional(),
};
const contactFields = { prospect_id: optionalId, email: optionalEmail, phone, position: text(255), notes: text(10_000) };

// The database rejects references to another tenant's rows; say so as a 404.
async function linked<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (dbErrorIncludes(error, 'CROSS_TENANT_REFERENCE') || dbErrorIncludes(error, 'FOREIGN KEY')) throw new AppError(404, 'Linked record not found');
    throw error;
  }
}

async function withContacts(store: TenantStore, prospects: Row[]): Promise<Row[]> {
  if (!prospects.length) return [];
  const contacts = await store.select('contacts', { where: { prospect_id: { op: 'in', value: prospects.map((row) => row.id) } }, direction: 'asc', limit: 1000 });
  return prospects.map((prospect) => ({ ...prospect, contacts: contacts.filter((contact) => contact.prospect_id === prospect.id) }));
}

prospectRoutes.get('/', async (c) => {
  const { store } = c.get('tenant');
  const status = filterParam(c, 'status');
  const search = (c.req.query('search') ?? '').trim().slice(0, 100);
  const prospects = await store.select('prospects', { ...pagination(c), where: { status }, search: { columns: ['name', 'company', 'industry'], text: search } });
  return c.json({ prospects: await withContacts(store, prospects), total: await store.count('prospects', { status }) });
});

prospectRoutes.post('/', requireCapability('crm.write'), async (c) => {
  const { store } = c.get('tenant');
  const input = await parseBody(c, z.object({ name: required(255), ...prospectFields }));
  const id = await store.insert('prospects', input);
  const [prospect] = await withContacts(store, [(await store.get('prospects', id))!]);
  return c.json({ prospect }, 201);
});

prospectRoutes.get('/pipeline/summary', async (c) => {
  const { store } = c.get('tenant');
  const rows: Row[] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await store.select('prospects', { limit: 1000, offset });
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return c.json({ summary: summarizeProspects(rows) });
});

prospectRoutes.get('/contacts', async (c) => {
  const where = { prospect_id: filterParam(c, 'prospectId') ?? filterParam(c, 'prospect_id') };
  return c.json({ contacts: await c.get('tenant').store.select('contacts', { ...pagination(c), where }) });
});

prospectRoutes.post('/contacts', requireCapability('crm.write'), async (c) => {
  const { store } = c.get('tenant');
  const input = await parseBody(c, z.object({ first_name: required(100), last_name: required(100), ...contactFields }));
  const id = await linked(store.insert('contacts', input));
  return c.json({ contact: await store.get('contacts', id) }, 201);
});

prospectRoutes.patch('/contacts/:id', requireCapability('crm.write'), async (c) => {
  const { store, can } = c.get('tenant');
  const contact = await store.get('contacts', c.req.param('id'));
  if (!contact) throw new AppError(404, 'Contact not found');
  const input = await parseBody(c, z.object({ first_name: required(100).optional(), last_name: required(100).optional(), ...contactFields }));
  // Consent was given for a number or address, not a person. A new one needs its own.
  const newPhone = input.phone !== undefined && input.phone !== contact.phone;
  const newEmail = input.email !== undefined && input.email !== contact.email;
  // The opt-out belongs to them too, so moving them away would erase it.
  if ((newPhone || newEmail) && contact.do_not_contact_at && !can('approve')) throw new AppError(403, 'This contact opted out. Someone who can approve must change the number or email.');
  await linked(
    store.update('contacts', contact.id, {
      ...input,
      ...(newPhone ? { whatsapp_opt_in_at: null, whatsapp_opt_in_source: null } : {}),
      ...(newEmail ? { email_opt_in_at: null, email_opt_in_source: null } : {}),
    }),
  );
  return c.json({ contact: await store.get('contacts', contact.id) });
});

// Consent changes are separate from ordinary edits so each one is recorded.
prospectRoutes.post('/contacts/:id/consent', requireCapability('crm.write'), async (c) => {
  const { store, id: tenantId, can } = c.get('tenant');
  const input = await parseBody(c, z.object({ whatsapp_opt_in: z.boolean().optional(), email_opt_in: z.boolean().optional(), source: text(500), do_not_contact: z.boolean().optional() }));
  const contact = await store.get('contacts', c.req.param('id'));
  if (!contact) throw new AppError(404, 'Contact not found');
  if (input.whatsapp_opt_in && !contact.phone) throw new AppError(400, 'Add a phone number first', 'VALIDATION');
  if (input.email_opt_in && !contact.email) throw new AppError(400, 'Add an email address first', 'VALIDATION');
  if ((input.whatsapp_opt_in || input.email_opt_in) && !input.source) throw new AppError(400, 'source: say how and when the contact agreed', 'VALIDATION');
  if (input.do_not_contact === false && !can('approve')) throw new AppError(403, 'Insufficient permissions');
  const change: Row = {};
  if (input.whatsapp_opt_in !== undefined) {
    change.whatsapp_opt_in_at = input.whatsapp_opt_in ? now() : null;
    change.whatsapp_opt_in_source = input.whatsapp_opt_in ? input.source : null;
  }
  if (input.email_opt_in !== undefined) {
    change.email_opt_in_at = input.email_opt_in ? now() : null;
    change.email_opt_in_source = input.email_opt_in ? input.source : null;
  }
  if (input.do_not_contact !== undefined) change.do_not_contact_at = input.do_not_contact ? now() : null;
  if (!Object.keys(change).length) throw new AppError(400, 'Nothing to change', 'VALIDATION');
  // Consent must not land on a number or address that changed a moment ago.
  const same = { ...(input.whatsapp_opt_in ? { phone: contact.phone } : {}), ...(input.email_opt_in ? { email: contact.email } : {}) };
  if (!(await store.update('contacts', contact.id, change, same))) throw new AppError(409, 'The contact changed. Reload and try again.', 'CONFLICT');
  await audit(c.env.WEBAURA_DB, tenantId, { type: 'user', id: c.get('user').id }, 'contact.consent_changed', { type: 'contact', id: contact.id }, input);
  return c.json({ contact: await store.get('contacts', contact.id) });
});

prospectRoutes.get('/conversations', async (c) => {
  const where = { status: filterParam(c, 'status'), prospect_id: filterParam(c, 'prospectId') ?? filterParam(c, 'prospect_id') };
  return c.json({ conversations: await c.get('tenant').store.select('conversations', { ...pagination(c), where }) });
});

prospectRoutes.post('/conversations', requireCapability('crm.write'), async (c) => {
  const { store } = c.get('tenant');
  const input = await parseBody(c, z.object({ prospect_id: optionalId, contact_id: optionalId, channel: required(50), subject: text(255) }));
  const id = await linked(store.insert('conversations', input));
  return c.json({ conversation: await store.get('conversations', id) }, 201);
});

prospectRoutes.get('/conversations/:id', async (c) => {
  const { store } = c.get('tenant');
  const conversation = await store.get('conversations', c.req.param('id'));
  if (!conversation) throw new AppError(404, 'Conversation not found');
  return c.json({ conversation: { ...conversation, messages: await store.select('messages', { where: { conversation_id: conversation.id }, direction: 'asc', limit: 500 }) } });
});

// Records a message that happened elsewhere (a call, an email). It sends nothing,
// and it cannot touch WhatsApp threads: a hand-typed "reply" there would fake the
// 24-hour window that decides whether free text may be sent.
prospectRoutes.post('/messages', requireCapability('crm.write'), async (c) => {
  const { store } = c.get('tenant');
  const input = await parseBody(c, z.object({ conversation_id: idField, direction: z.enum(['incoming', 'outgoing']), content: required(10_000), metadata: jsonObject.optional() }));
  const conversation = await store.get('conversations', input.conversation_id);
  if (!conversation) throw new AppError(404, 'Conversation not found');
  if (conversation.channel.toLowerCase() === 'whatsapp') throw new AppError(409, 'WhatsApp messages are recorded automatically');
  const id = await store.insert('messages', { ...input, type: input.direction === 'incoming' ? 'inbound' : 'outbound' });
  return c.json({ message: await store.get('messages', id) }, 201);
});

prospectRoutes.get('/:id', async (c) => {
  const { store } = c.get('tenant');
  const found = await store.get('prospects', c.req.param('id'));
  if (!found) throw new AppError(404, 'Prospect not found');
  const [prospect] = await withContacts(store, [found]);
  return c.json({ prospect });
});

prospectRoutes.patch('/:id', requireCapability('crm.write'), async (c) => {
  const { store } = c.get('tenant');
  const input = await parseBody(c, z.object({ name: required(255).optional(), ...prospectFields }));
  if (!(await store.update('prospects', c.req.param('id'), input))) throw new AppError(404, 'Prospect not found');
  const [prospect] = await withContacts(store, [(await store.get('prospects', c.req.param('id')))!]);
  return c.json({ prospect });
});

prospectRoutes.delete('/:id', requireCapability('crm.delete'), async (c) => {
  const { store, id: tenantId } = c.get('tenant');
  const id = c.req.param('id');
  if (!(await store.remove('prospects', id))) throw new AppError(404, 'Prospect not found');
  await audit(c.env.WEBAURA_DB, tenantId, { type: 'user', id: c.get('user').id }, 'prospect.deleted', { type: 'prospect', id });
  return c.json({ success: true });
});
