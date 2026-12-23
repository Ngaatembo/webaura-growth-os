import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { requireCapability, requireTenant, throttle } from '../lib/auth';
import { id, required, text } from '../lib/fields';
import { AppError, filterParam, idempotencyKey, pagination, parseBody } from '../lib/http';
import type { AppEnv } from '../lib/types';
import { startRun } from '../services/agent-runtime';
import { approve, backToDraft, getOperation, reject, resolveReview, type Operation } from '../services/operations';
import { hasOptedOut } from '../services/checks';
import { emailSender } from '../services/email';
import { CHANNELS, channelOf, messagePayload } from '../services/outreach';
import { enqueue } from '../services/runs';
import { E164 } from '../services/whatsapp';
import { presentRun } from './agents';

export const outreachRoutes = new Hono<AppEnv>();
outreachRoutes.use('*', requireTenant);

// Starts the workflow. The answer is a run to poll; the operation appears when the
// draft is ready.
outreachRoutes.post('/drafts', requireCapability('agents.run'), async (c) => {
  const { store, id: tenantId } = c.get('tenant');
  const input = await parseBody(c, z.object({ contact_id: id, channel: z.enum(CHANNELS).default('whatsapp'), goal: required(2000) }));
  const contact = await store.get('contacts', input.contact_id);
  if (!contact) throw new AppError(404, 'Contact not found');
  // Checked again before sending; checked here so we do not pay for a useless draft.
  if (await hasOptedOut(store, contact)) throw new AppError(422, 'This contact asked not to be contacted', 'OPTED_OUT');
  if (input.channel === 'email') {
    if (!contact.email) throw new AppError(422, 'The contact needs an email address', 'NO_EMAIL');
    if (!contact.email_opt_in_at) throw new AppError(422, 'Record the contact’s consent to email first', 'NO_CONSENT');
    if (!(await emailSender(store))) throw new AppError(422, 'Fill in the email sender details under Integrations first', 'NO_SENDER');
  } else {
    if (!E164.test(contact.phone ?? '')) throw new AppError(422, 'The contact needs a phone number in international format', 'NO_PHONE');
    if (!contact.whatsapp_opt_in_at) throw new AppError(422, 'Record the contact’s WhatsApp consent first', 'NO_CONSENT');
  }
  await throttle(c.env.WEBAURA_DB, `agent-run:${tenantId}`, 60, 60);
  const { run, created } = await startRun(c.env, store, {
    agentId: 'sales',
    kind: 'outreach',
    input,
    options: {},
    userId: c.get('user').id,
    idempotencyKey: idempotencyKey(c),
  });
  return c.json({ run: presentRun(run) }, created ? 202 : 200);
});

export const operationRoutes = new Hono<AppEnv>();
operationRoutes.use('*', requireTenant);

operationRoutes.get('/', async (c) => {
  const { store } = c.get('tenant');
  const where = { status: filterParam(c, 'status'), run_id: filterParam(c, 'run_id'), contact_id: filterParam(c, 'contact_id') };
  return c.json({ operations: await store.select('operations', { ...pagination(c), where }), total: await store.count('operations', where) });
});

operationRoutes.get('/:id', async (c) => {
  const { store } = c.get('tenant');
  const operation = await getOperation(store, c.req.param('id'));
  return c.json({ operation, events: await store.select('operation_events', { where: { operation_id: operation.id }, orderBy: 'id', direction: 'asc', limit: 200 }) });
});

const answer = (c: Context<AppEnv>, operation: Operation) => c.json({ operation });
const verifyAgain = (c: Context<AppEnv>, operation: Operation) => enqueue(c.env, { type: 'operation.verify', tenantId: c.get('tenant').id, id: operation.id });

operationRoutes.post('/:id/approve', requireCapability('approve'), async (c) => {
  const { store, id: tenantId, role } = c.get('tenant');
  const { payload_hash: hash } = await parseBody(c, z.object({ payload_hash: required(128) }));
  const operation = await approve(store, c.req.param('id'), { id: c.get('user').id, mayApproveOwn: role === 'owner' || role === 'admin' }, hash);
  await enqueue(c.env, { type: 'operation.execute', tenantId, id: operation.id });
  return answer(c, operation);
});

operationRoutes.post('/:id/reject', requireCapability('approve'), async (c) => {
  const { reason } = await parseBody(c, z.object({ reason: text(1000) }));
  return answer(c, await reject(c.get('tenant').store, c.req.param('id'), c.get('user').id, reason ?? null));
});

// An edit goes back through every check and needs a new approval.
operationRoutes.post('/:id/revise', requireCapability('agents.run'), async (c) => {
  const { store } = c.get('tenant');
  const input = await parseBody(c, z.object({ text: required(4000), subject: required(500).optional() }));
  const current = await getOperation(store, c.req.param('id'));
  const channel = channelOf(current.type);
  if (!channel) throw new AppError(409, 'This action cannot be edited');
  const operation = await backToDraft(store, current.id, c.get('user').id, { ...current.payload, text: input.text, ...(channel === 'email' && input.subject ? { subject: input.subject } : {}) }, 'Edited');
  await verifyAgain(c, operation);
  return answer(c, operation);
});

// Same content, checked against the contact as it is now (new number, new
// consent) and, for email, the sender as it is now.
operationRoutes.post('/:id/recheck', requireCapability('agents.run'), async (c) => {
  const { store } = c.get('tenant');
  const current = await getOperation(store, c.req.param('id'));
  const contact = current.contact_id ? await store.get('contacts', current.contact_id) : null;
  const channel = channelOf(current.type);
  const payload = contact && channel ? await messagePayload(store, channel, contact, current.payload) : null;
  const operation = await backToDraft(store, current.id, c.get('user').id, payload, 'Checked again');
  await verifyAgain(c, operation);
  return answer(c, operation);
});

operationRoutes.post('/:id/resolve', requireCapability('approve'), async (c) => {
  const { note } = await parseBody(c, z.object({ note: required(1000) }));
  return answer(c, await resolveReview(c.get('tenant').store, c.req.param('id'), c.get('user').id, note));
});
