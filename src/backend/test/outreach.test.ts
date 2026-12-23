import { beforeEach, describe, expect, test } from 'vitest';
import { sweep } from '../src/jobs';
import { hmacSha256, toHex } from '../src/lib/crypto';
import { TenantStore } from '../src/lib/d1';
import { AGENTS, getAgent } from '../src/services/agent-definitions';
import { AgentStore } from '../src/services/agent-store';
import { ungrounded } from '../src/services/checks';
import { executeOperation } from '../src/services/outreach';
import { type Account, type Handler, GRAPH, GROQ, OPENROUTER, addMember, call, chat, db, drain, env, jobs, newOwner, stubFetch } from './helpers';

const PHONE = '+263771234567';
const GOOD = 'KwikQuote here: we help builders send quotes from $15 a month. Would a short demo help?';
let owner: Account;
let contactId: string;
let prospectId: string;

const accepted: Handler = () => Response.json({ messages: [{ id: 'wamid.1' }] });
const drafts = (message = GOOD): Handler => () => chat({ message });
const passes: Handler = () => chat({ verdict: 'pass', issues: [] }, { prompt_tokens: 10, completion_tokens: 5, cost: 0.0001 } as object);
const happy = () => ({ [GROQ]: drafts(), [OPENROUTER]: passes, [GRAPH]: accepted });

beforeEach(async () => {
  jobs.length = 0;
  await db.batch([db.prepare('DELETE FROM provider_health'), db.prepare('UPDATE operations SET provider_ref = NULL')]);
  owner = await newOwner('KwikQuote');
  env.WHATSAPP_TENANT_ID = owner.tenantId;
  await call('POST', '/tenants/business-profile', owner.token, { name: 'KwikQuote', description: 'Quoting app for builders, from $15 a month' });
  prospectId = (await call('POST', '/prospects', owner.token, { name: 'Moyo Builders' })).body.prospect.id;
  contactId = (await call('POST', '/prospects/contacts', owner.token, { prospectId, firstName: 'Tariro', lastName: 'Moyo', phone: PHONE })).body.contact.id;
  await call('POST', `/prospects/contacts/${contactId}/consent`, owner.token, { whatsappOptIn: true, source: 'Website form' });
  await call('POST', '/integrations', owner.token, { provider: 'whatsapp', providerType: 'communication', name: 'WhatsApp', config: { template_name: 'intro', template_language: 'en' } });
});

const draft = (token = owner.token, headers = {}) => call('POST', '/outreach/drafts', token, { contactId, goal: 'Offer a demo' }, headers);
async function operationOf(runId: string) {
  const list = (await call('GET', `/operations?run_id=${runId}`, owner.token)).body.operations;
  return list[0] ? (await call('GET', `/operations/${list[0].id}`, owner.token)).body : null;
}
async function drafted() {
  const { body } = await draft();
  await drain();
  return operationOf(body.run.id);
}
const approve = (operation: any, token = owner.token) => call('POST', `/operations/${operation.id}/approve`, token, { payloadHash: operation.payload_hash });
const reload = async (operation: any) => (await call('GET', `/operations/${operation.id}`, owner.token)).body;

async function webhook(value: object, secret = 'test-app-secret') {
  const body = JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '1000' }, ...value } }] }] });
  return call('POST', '/webhooks/whatsapp', null, body, { 'X-Hub-Signature-256': `sha256=${toHex(await hmacSha256(secret, body))}` });
}
const status = (id: string, state: string, extra = {}) => webhook({ statuses: [{ id, status: state, timestamp: '1', ...extra }] });

describe('the complete workflow', () => {
  test('draft, verify, approve, send, confirm', async () => {
    const calls = stubFetch(happy());
    const { operation } = await drafted();
    expect(operation).toMatchObject({ status: 'VERIFIED', payload: { to: PHONE, first_name: 'Tariro', text: GOOD }, creator_family: 'gpt-oss' });
    // Reviewed by another provider and family, which was shown only facts and message.
    expect(calls.map((c) => c.host)).toEqual([GROQ, OPENROUTER]);
    expect(operation.verification.review).toMatchObject({ status: 'pass', model: 'openrouter/llama-3.3-70b' });
    expect(Object.keys(JSON.parse(calls[1].body.messages[1].content))).toEqual(['FACTS', 'MESSAGE']);

    // Nothing is sent before a person approves.
    await sweep(env);
    await drain();
    expect(calls.some((c) => c.host === GRAPH)).toBe(false);

    expect((await approve(operation)).body.operation.status).toBe('APPROVED');
    await drain();
    const sends = calls.filter((c) => c.host === GRAPH);
    expect(sends).toHaveLength(1);
    expect(sends[0].body).toMatchObject({
      to: '263771234567', type: 'template', biz_opaque_callback_data: operation.id,
      template: { name: 'intro', language: { code: 'en' }, components: [{ parameters: [{ text: 'Tariro' }, { text: GOOD }] }] },
    });

    // Accepted by the API is not delivered.
    expect((await reload(operation)).operation).toMatchObject({ status: 'EXECUTED', provider_ref: 'wamid.1' });
    await status('wamid.1', 'sent');
    expect((await reload(operation)).operation.status).toBe('EXECUTED');
    await status('wamid.1', 'delivered');
    await status('wamid.1', 'delivered');
    const done = await reload(operation);
    expect(done.operation).toMatchObject({ status: 'CONFIRMED', provider_status: 'delivered' });
    expect(done.events.map((e: any) => [e.to_status, e.actor_type])).toEqual([
      ['DRAFT', 'agent'], ['CHECKING', 'system'], ['VERIFIED', 'system'], ['APPROVED', 'user'], ['EXECUTED', 'system'], ['CONFIRMED', 'provider'],
    ]);
    expect((await call('GET', `/prospects/${prospectId}`, owner.token)).body.prospect.status).toBe('contacted');
    const [conversation] = (await call('GET', '/prospects/conversations', owner.token)).body.conversations;
    expect((await call('GET', `/prospects/conversations/${conversation.id}`, owner.token)).body.conversation.messages).toMatchObject([{ content: GOOD, direction: 'outgoing' }]);
    expect((await call('GET', '/dashboard/stats', owner.token)).body.operations.confirmed).toBe(1);
  });

  test('a delivery failure reported by WhatsApp ends as FAILED', async () => {
    stubFetch(happy());
    const { operation } = await drafted();
    await approve(operation);
    await drain();
    await status('wamid.1', 'failed', { errors: [{ title: 'Not a WhatsApp user' }] });
    expect((await reload(operation)).operation).toMatchObject({ status: 'FAILED', error: 'Not a WhatsApp user' });
  });
});

describe('drafting', () => {
  test('the same idempotency key starts one run and one draft', async () => {
    const calls = stubFetch(happy());
    const headers = { 'Idempotency-Key': 'same-key-123' };
    const [first, second] = await Promise.all([draft(owner.token, headers), draft(owner.token, headers)]);
    expect(first.body.run.id).toBe(second.body.run.id);
    jobs.push(...jobs);
    await drain();
    expect(calls.filter((c) => c.host === GROQ)).toHaveLength(1);
    expect((await call('GET', '/operations', owner.token)).body.operations).toHaveLength(1);
    const changed = await call('POST', '/outreach/drafts', owner.token, { contactId, goal: 'Different' }, headers);
    expect(changed.status).toBe(422);
  });

  test('is refused before spending anything without consent or after opt-out', async () => {
    const calls = stubFetch({});
    await call('POST', `/prospects/contacts/${contactId}/consent`, owner.token, { doNotContact: true });
    expect((await draft()).body.code).toBe('OPTED_OUT');
    await call('POST', `/prospects/contacts/${contactId}/consent`, owner.token, { doNotContact: false, whatsappOptIn: false });
    expect((await draft()).body.code).toBe('NO_CONSENT');
    expect(calls).toHaveLength(0);
  });

  test('model failure retries, then fails visibly', async () => {
    stubFetch({ [GROQ]: () => new Response('', { status: 400 }), [OPENROUTER]: () => new Response('', { status: 400 }) });
    const { body } = await draft();
    const runId = body.run.id;
    expect((await drain()).retried).toBe(1);
    expect((await call('GET', `/agents/runs/${runId}`, owner.token)).body.run.status).toBe('pending');
    for (let i = 0; i < 2; i++) { jobs.push({ type: 'agent.run', tenantId: owner.tenantId, id: runId }); await drain(); }
    expect((await call('GET', `/agents/runs/${runId}`, owner.token)).body.run).toMatchObject({ status: 'failed', attempts: 3 });
  });

  test('malformed model output fails instead of becoming a draft', async () => {
    stubFetch({ [GROQ]: () => chat('Sure! Here is your message') });
    const { body } = await draft();
    await drain();
    expect((await call('GET', `/agents/runs/${body.run.id}`, owner.token)).body.run.status).toBe('failed');
    expect(await operationOf(body.run.id)).toBeNull();
  });

  test('a crashed run is picked up again after its lease ends, not before', async () => {
    stubFetch(happy());
    const { body } = await draft();
    jobs.length = 0;
    const set = (lease: string) => db.prepare("UPDATE agent_runs SET status = 'running', attempts = 1, lease_expires_at = ? WHERE id = ?").bind(lease, body.run.id).run();
    await set('2099-01-01T00:00:00.000Z');
    await sweep(env);
    expect(jobs).toHaveLength(0);
    await set('2020-01-01T00:00:00.000Z');
    await sweep(env);
    await drain();
    expect((await operationOf(body.run.id)).operation.status).toBe('VERIFIED');
  });
});

describe('verification', () => {
  test('finds numbers and links that are not in the facts', () => {
    const facts = { description: 'From $1,500 at https://kwikquote.co', goal: '2 demos' };
    expect(ungrounded('Only $1500, see www.kwikquote.co. 2 demos!', facts)).toEqual([]);
    expect(ungrounded('Save 40% at evil.example/x, call 0771', facts)).toEqual(['evil.example/x', '40', '0771']);
  });

  test.each([
    ['an invented price', 'KwikQuote is only $9 today. Interested?', 'facts_supported'],
    ['a placeholder', 'Hello from [Your Name] at KwikQuote', 'no_placeholders'],
    ['a line break in a template', 'KwikQuote here.\nWant a demo?', 'template_format'],
    ['an over-long message', 'KwikQuote '.repeat(120), 'length'],
  ])('%s stops at NEEDS_REVIEW and nobody can wave it through', async (_name, message, failing) => {
    const calls = stubFetch({ ...happy(), [GROQ]: drafts(message) });
    const { operation } = await drafted();
    expect(operation.status).toBe('NEEDS_REVIEW');
    expect(operation.verification.checks.filter((c: any) => !c.passed).map((c: any) => c.name)).toEqual([failing]);
    expect(calls.some((c) => c.host === OPENROUTER)).toBe(false);
    expect((await call('POST', `/operations/${operation.id}/resolve`, owner.token, { note: 'fine' })).body.code).toBe('CHECKS_FAILED');
    expect((await approve(operation)).status).toBe(409);
  });

  test('a doubtful or missing reviewer needs a person, who must leave a note', async () => {
    for (const reviewer of [() => chat({ verdict: 'fail', issues: ['Pushy'] }), () => chat({ verdict: 'pass', issues: ['but odd'] }), () => chat('yes'), () => new Response('', { status: 400 })] as Handler[]) {
      stubFetch({ ...happy(), [OPENROUTER]: reviewer });
      const { operation } = await drafted();
      expect(operation).toMatchObject({ status: 'NEEDS_REVIEW', checks_passed: 1 });
      expect((await approve(operation)).status).toBe(409);
      expect((await call('POST', `/operations/${operation.id}/resolve`, owner.token, {})).status).toBe(400);
      const resolved = await call('POST', `/operations/${operation.id}/resolve`, owner.token, { note: 'Read it, fine' });
      expect(resolved.body.operation.status).toBe('VERIFIED');
      await call('POST', `/operations/${operation.id}/reject`, owner.token, {});
    }
  });

  test('the author’s own model family never reviews', async () => {
    const calls = stubFetch(happy());
    const key = env.OPENROUTER_API_KEY;
    env.OPENROUTER_API_KEY = '';
    try {
      const { operation } = await drafted();
      expect(operation).toMatchObject({ status: 'NEEDS_REVIEW', verification: { review: { status: 'unavailable' } } });
      expect(calls).toHaveLength(1);
    } finally {
      env.OPENROUTER_API_KEY = key;
    }
  });
});

describe('approval', () => {
  test('covers exactly the content that was seen', async () => {
    stubFetch(happy());
    const { operation } = await drafted();
    const revised = await call('POST', `/operations/${operation.id}/revise`, owner.token, { text: 'KwikQuote here. Would a demo help?' });
    expect(revised.body.operation).toMatchObject({ status: 'DRAFT', checks_passed: 0, approved_by: null });
    await drain();
    expect((await approve(operation)).status).toBe(409);
    expect((await approve((await reload(operation)).operation)).status).toBe(200);
  });

  test('needs a second person unless an owner or admin asks', async () => {
    stubFetch(happy());
    const manager = await addMember(owner, 'manager');
    const employee = await addMember(owner, 'employee');
    const approver = await addMember(owner, 'approver');
    const { body } = await draft(manager.token);
    await drain();
    const { operation } = await operationOf(body.run.id);
    expect((await approve(operation, employee.token)).status).toBe(403);
    expect((await approve(operation, manager.token)).body.code).toBe('SELF_APPROVAL');
    expect((await approve(operation, approver.token)).status).toBe(200);
  });

  test('redirecting a message to a new number makes you its author', async () => {
    stubFetch(happy());
    const manager = await addMember(owner, 'manager');
    const { operation } = await drafted();
    await call('PATCH', `/prospects/contacts/${contactId}`, manager.token, { phone: '+263770000001' });
    await call('POST', `/prospects/contacts/${contactId}/consent`, manager.token, { whatsappOptIn: true, source: 'x' });
    await db.prepare("UPDATE operations SET status = 'APPROVED', approved_by = 'x', approved_payload_hash = payload_hash, last_actor_type = 'user' WHERE id = ?").bind(operation.id).run();
    await db.prepare("UPDATE operations SET status = 'NEEDS_REVIEW' WHERE id = ?").bind(operation.id).run();
    await call('POST', `/operations/${operation.id}/recheck`, manager.token, {});
    await drain();
    const again = (await reload(operation)).operation;
    expect(again).toMatchObject({ status: 'VERIFIED', payload: { to: '+263770000001' } });
    expect((await approve(again, manager.token)).body.code).toBe('SELF_APPROVAL');
  });

  test('the database refuses to skip steps even if the code tried', async () => {
    stubFetch(happy());
    const { operation } = await drafted();
    const sql = (set: string) => db.prepare(`UPDATE operations SET ${set} WHERE id = ?`).bind(operation.id).run();
    await expect(sql("status = 'EXECUTED', provider_ref = 'x'")).rejects.toThrow('ILLEGAL_TRANSITION');
    await expect(sql("status = 'APPROVED', approved_by = 'x', approved_payload_hash = payload_hash, last_actor_type = 'agent'")).rejects.toThrow('APPROVAL_REQUIRES_USER');
    await expect(sql("status = 'APPROVED', approved_by = 'x', approved_payload_hash = 'other', last_actor_type = 'user'")).rejects.toThrow('APPROVAL_REQUIRES_USER');
    await expect(sql("payload = '{}'")).rejects.toThrow('PAYLOAD_LOCKED');
    await expect(db.prepare('DELETE FROM operation_events').run()).rejects.toThrow('APPEND_ONLY');
    await expect(db.prepare('DELETE FROM audit_logs').run()).rejects.toThrow('APPEND_ONLY');
    await approve(operation);
    await expect(sql("status = 'EXECUTED'")).rejects.toThrow('EXECUTED_REQUIRES_PROVIDER_REF');
    await sql("status = 'EXECUTED', provider_ref = 'y'");
    await expect(sql("status = 'CONFIRMED', last_actor_type = 'system'")).rejects.toThrow('CONFIRMATION_REQUIRES_PROVIDER');
  });
});

describe('sending', () => {
  const sendWith = async (graph: Handler, before?: (operation: any) => Promise<unknown>) => {
    const calls = stubFetch({ ...happy(), [GRAPH]: graph });
    const { operation } = await drafted();
    expect((await approve(operation)).status).toBe(200);
    await before?.(operation);
    const { retried } = await drain();
    return { operation: (await reload(operation)).operation, sends: calls.filter((c) => c.host === GRAPH).length, retried, calls };
  };

  test('duplicate jobs send once', async () => {
    const result = await sendWith(accepted, async () => void jobs.push(...jobs, ...jobs));
    expect(result).toMatchObject({ sends: 1, operation: { status: 'EXECUTED' } });
  });

  test('workers racing on the same approval send once', async () => {
    const calls = stubFetch({ ...happy(), [GRAPH]: async () => { await new Promise((r) => setTimeout(r, 30)); return Response.json({ messages: [{ id: 'wamid.race' }] }); } });
    const { operation } = await drafted();
    await approve(operation);
    jobs.length = 0;
    await Promise.all(Array.from({ length: 5 }, () => executeOperation(env, owner.tenantId, operation.id)));
    expect(calls.filter((c) => c.host === GRAPH)).toHaveLength(1);
    expect((await reload(operation)).operation.status).toBe('EXECUTED');
  });

  test('an unclear outcome is never retried automatically', async () => {
    for (const graph of [() => { throw new TypeError('reset'); }, () => new Response('{}', { status: 502 }), () => Response.json({})] as Handler[]) {
      const { operation, sends, calls } = await sendWith(graph);
      expect(operation.status).toBe('NEEDS_REVIEW');
      expect(operation.error).toContain('may or may not have been sent');
      jobs.push({ type: 'operation.execute', tenantId: owner.tenantId, id: operation.id });
      await drain();
      await sweep(env);
      await drain();
      expect(calls.filter((c) => c.host === GRAPH)).toHaveLength(sends);
      await call('POST', `/operations/${operation.id}/reject`, owner.token, {});
    }
  });

  test('a webhook settles a send whose response was lost', async () => {
    const { operation } = await sendWith(() => { throw new TypeError('reset'); });
    await status('wamid.lost', 'delivered', { biz_opaque_callback_data: operation.id });
    expect((await reload(operation)).operation).toMatchObject({ status: 'CONFIRMED', provider_ref: 'wamid.lost' });
  });

  test('a webhook that beats our own bookkeeping is not lost', async () => {
    let id = '';
    const { operation } = await sendWith(
      async () => { await status('wamid.fast', 'delivered', { biz_opaque_callback_data: id }); return Response.json({ messages: [{ id: 'wamid.fast' }] }); },
      async (op) => { id = op.id; },
    );
    expect(operation).toMatchObject({ status: 'CONFIRMED', provider_ref: 'wamid.fast' });
    expect(await new TenantStore(db, owner.tenantId).count('messages')).toBe(1);
  });

  test('a rate limit keeps the approval and tries later', async () => {
    let first = true;
    const { operation, retried } = await sendWith(() => { if (!first) return accepted('', null, {}) as Response; first = false; return Response.json({ error: { code: 130429, message: 'slow' } }, { status: 400 }); });
    expect(retried).toBe(1);
    expect(operation).toMatchObject({ status: 'APPROVED', claimed_at: null });
    jobs.push({ type: 'operation.execute', tenantId: owner.tenantId, id: operation.id });
    await drain();
    expect((await reload(operation)).operation.status).toBe('EXECUTED');
  });

  test('a clear refusal is FAILED', async () => {
    const { operation } = await sendWith(() => Response.json({ error: { code: 131026, message: 'Undeliverable' } }, { status: 400 }));
    expect(operation).toMatchObject({ status: 'FAILED', error: 'WhatsApp error 131026: Undeliverable' });
  });

  test.each<[string, () => Promise<unknown>]>([
    ['opted out', () => call('POST', `/prospects/contacts/${contactId}/consent`, owner.token, { doNotContact: true })],
    ['changed number', () => call('PATCH', `/prospects/contacts/${contactId}`, owner.token, { phone: '+263770000001' })],
    ['old approval', () => db.prepare("UPDATE operations SET approved_at = '2020-01-01T00:00:00.000Z' WHERE status = 'APPROVED'").run()],
    ['another tenant’s sender', async () => { env.WHATSAPP_TENANT_ID = 'someone-else'; }],
  ])('checks again just before sending: %s', async (_name, change) => {
    const { operation, sends } = await sendWith(accepted, change);
    expect(sends).toBe(0);
    expect(operation.status).toBe('NEEDS_REVIEW');
  });

  test('an interrupted send goes to a person', async () => {
    const calls = stubFetch(happy());
    const { operation } = await drafted();
    await approve(operation);
    jobs.length = 0;
    await db.prepare("UPDATE operations SET claimed_at = '2020-01-01T00:00:00.000Z' WHERE id = ?").bind(operation.id).run();
    await sweep(env);
    await drain();
    expect((await reload(operation)).operation.status).toBe('NEEDS_REVIEW');
    expect(calls.some((c) => c.host === GRAPH)).toBe(false);
  });

  test('a lost job is recovered by the sweeper', async () => {
    stubFetch(happy());
    const { operation } = await drafted();
    await approve(operation);
    jobs.length = 0;
    await db.prepare("UPDATE operations SET updated_at = '2020-01-01T00:00:00.000Z' WHERE id = ?").bind(operation.id).run();
    await sweep(env);
    await drain();
    expect((await reload(operation)).operation.status).toBe('EXECUTED');
  });

  test('the same contact is not messaged twice in a row, but a reply reopens the chat', async () => {
    const calls = stubFetch({ ...happy(), [GRAPH]: () => Response.json({ messages: [{ id: `wamid.${crypto.randomUUID()}` }] }) });
    await approve((await drafted()).operation);
    await drain();
    const again = (await drafted()).operation;
    expect(again.verification.checks.filter((c: any) => !c.passed).map((c: any) => c.name)).toEqual(['not_messaged_recently']);
    await webhook({ messages: [{ id: 'in.1', from: '263771234567', type: 'text', text: { body: 'Tell me more' }, timestamp: '1' }] });
    const reply = (await drafted()).operation;
    expect(reply.status).toBe('VERIFIED');
    await approve(reply);
    await drain();
    expect(calls.filter((c) => c.host === GRAPH).at(-1)!.body).toMatchObject({ type: 'text', text: { body: GOOD } });
  });
});

describe('webhooks', () => {
  test('are ignored without a valid signature', async () => {
    expect((await webhook({ statuses: [{ id: 'x', status: 'delivered' }] }, 'wrong')).status).toBe(403);
    expect((await call('POST', '/webhooks/whatsapp', null, '{}')).status).toBe(403);
    expect((await call('GET', '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1')).status).toBe(403);
    expect((await call('GET', '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=test-verify&hub.challenge=42')).body).toBe(42);
  });

  test('STOP opts the number out on every contact that has it', async () => {
    await call('POST', '/prospects/contacts', owner.token, { firstName: 'Dup', lastName: 'Moyo', phone: PHONE });
    expect((await webhook({ messages: [{ id: 'in.stop', from: '263771234567', type: 'text', text: { body: 'Stop.' }, timestamp: '1' }] })).status).toBe(200);
    const { contacts } = (await call('GET', '/prospects/contacts', owner.token)).body;
    expect(contacts.map((c: any) => Boolean(c.do_not_contact_at))).toEqual([true, true]);
  });

  test('an opt-out cannot be lost by editing the number away', async () => {
    const employee = await addMember(owner, 'employee');
    await call('POST', `/prospects/contacts/${contactId}/consent`, employee.token, { doNotContact: true });
    expect((await call('PATCH', `/prospects/contacts/${contactId}`, employee.token, { phone: '+263770000001' })).status).toBe(403);
    expect((await call('PATCH', `/prospects/contacts/${contactId}`, employee.token, { position: 'Owner' })).status).toBe(200);
  });

  test('cannot affect another tenant or unknown messages', async () => {
    stubFetch(happy());
    const { operation } = await drafted();
    env.WHATSAPP_TENANT_ID = (await newOwner()).tenantId;
    expect((await status('wamid.zzz', 'delivered', { biz_opaque_callback_data: operation.id })).status).toBe(200);
    expect((await reload(operation)).operation.status).toBe('VERIFIED');
  });

  test('a hand-written reply cannot open the free-text window', async () => {
    const conversation = await call('POST', '/prospects/conversations', owner.token, { contactId, channel: 'WhatsApp' });
    expect((await call('POST', '/prospects/messages', owner.token, { conversationId: conversation.body.conversation.id, direction: 'incoming', content: 'hi' })).status).toBe(409);
  });
});

describe('agents', () => {
  test('read only the tables they declare, and never credentials through a wildcard', async () => {
    const store = new TenantStore(db, owner.tenantId);
    await expect(new AgentStore(store, getAgent('creative')!).select('contacts')).rejects.toMatchObject({ code: 'AGENT_FORBIDDEN' });
    const supervisor = new AgentStore(store, getAgent('operations-supervisor')!);
    expect(await supervisor.select('contacts')).toHaveLength(1);
    for (const table of ['connected_accounts', 'memberships', 'audit_logs'] as const) await expect(supervisor.select(table)).rejects.toMatchObject({ code: 'AGENT_FORBIDDEN' });
  });

  test('general agents validate input, run, and report real cost', async () => {
    const calls = stubFetch({ [GROQ]: () => chat({ executiveSummary: 'ok', risks: [] }) });
    expect(AGENTS).toHaveLength(12);
    expect((await call('POST', '/agents/run', owner.token, { agentId: 'business-strategy', input: {} })).body.error).toContain('businessProfile is required');
    const { body, status: code } = await call('POST', '/agents/run', owner.token, { agentId: 'business-strategy', input: { businessProfile: {} } });
    expect(code).toBe(202);
    await drain();
    expect((await call('GET', `/agents/runs/${body.run.id}`, owner.token)).body.run).toMatchObject({ status: 'completed', output: { executiveSummary: 'ok' }, tokens_used: 150, cost: 0.000073, agent_definition: { name: 'Business Strategy Agent' } });
    expect(calls[0].body.messages[0].content).toContain('You have no tools');
  });
});
