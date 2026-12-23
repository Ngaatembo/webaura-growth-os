import { beforeEach, describe, expect, test } from 'vitest';
import { sweep } from '../src/jobs';
import { hmacSha256, toBase64, toHex } from '../src/lib/crypto';
import { executeOperation } from '../src/services/outreach';
import { type Account, type Handler, GROQ, OPENROUTER, RESEND, addMember, call, chat, db, drain, env, jobs, newOwner, stubFetch } from './helpers';

const EMAIL = 'tariro@moyo.example';
const SUBJECT = 'Quotes in minutes';
const TEXT = 'Hi Tariro,\n\nKwikQuote helps builders send quotes from $15 a month. Would a short demo help?\n\nKwikQuote';
const SENDER = { from_name: 'KwikQuote', from_email: 'hello@mail.kwikquote.example', reply_to: 'sales@kwikquote.example', postal_address: '1 Main Street, Harare' };
let owner: Account;
let contactId: string;
let prospectId: string;
let integrationId: string;

const accepted: Handler = () => Response.json({ id: 're_1' });
const drafts = (subject = SUBJECT, message = TEXT): Handler => () => chat({ subject, message });
const passes: Handler = () => chat({ verdict: 'pass', issues: [] });
const happy = () => ({ [GROQ]: drafts(), [OPENROUTER]: passes, [RESEND]: accepted });
const consent = (body: object, id = contactId, token = owner.token) => call('POST', `/prospects/contacts/${id}/consent`, token, body);
const addContact = async (fields: object) => (await call('POST', '/prospects/contacts', owner.token, { firstName: 'Tariro', lastName: 'Moyo', ...fields })).body.contact.id;
const contact = async (id = contactId) => (await call('GET', '/prospects/contacts', owner.token)).body.contacts.find((c: any) => c.id === id);

beforeEach(async () => {
  jobs.length = 0;
  await db.batch([db.prepare('DELETE FROM provider_health'), db.prepare('UPDATE operations SET provider_ref = NULL')]);
  owner = await newOwner('KwikQuote');
  env.EMAIL_TENANT_ID = owner.tenantId;
  await call('POST', '/tenants/business-profile', owner.token, { name: 'KwikQuote', description: 'Quoting app for builders, from $15 a month' });
  prospectId = (await call('POST', '/prospects', owner.token, { name: 'Moyo Builders' })).body.prospect.id;
  contactId = await addContact({ prospectId, email: 'Tariro@Moyo.example ' });
  await consent({ emailOptIn: true, source: 'Website form' });
  integrationId = (await call('POST', '/integrations', owner.token, { provider: 'email', providerType: 'communication', name: 'Email', config: SENDER })).body.integration.id;
});

const draft = (token = owner.token, id = contactId) => call('POST', '/outreach/drafts', token, { contactId: id, channel: 'email', goal: 'Offer a demo' });
async function drafted() {
  const { body } = await draft();
  await drain();
  return (await call('GET', `/operations?run_id=${body.run.id}`, owner.token)).body.operations[0];
}
const approve = (operation: any, token = owner.token) => call('POST', `/operations/${operation.id}/approve`, token, { payloadHash: operation.payload_hash });
const reload = async (operation: any) => (await call('GET', `/operations/${operation.id}`, owner.token)).body.operation;
const failing = (operation: any) => operation.verification.checks.filter((c: any) => !c.passed).map((c: any) => c.name);

async function sendWith(resend: Handler, before?: (operation: any) => Promise<unknown>) {
  const calls = stubFetch({ ...happy(), [RESEND]: resend });
  const draftOperation = await drafted();
  expect(draftOperation.status, JSON.stringify(draftOperation.verification)).toBe('VERIFIED');
  expect((await approve(draftOperation)).status).toBe(200);
  await before?.(draftOperation);
  const { retried } = await drain();
  const sends = () => calls.filter((c) => c.host === RESEND);
  return { operation: await reload(draftOperation), sends, retried };
}

let eventId = 0;
async function webhook(type: string, data: object = {}, { secret = env.RESEND_WEBHOOK_SECRET!, age = 0, id = `msg_${++eventId}`, tamper = '' } = {}) {
  const body = JSON.stringify({ type: `email.${type}`, created_at: '2026-12-23T00:00:00Z', data: { email_id: 're_1', to: [EMAIL], ...data } });
  const timestamp = String(Math.floor(Date.now() / 1000) - age);
  const signature = toBase64(await hmacSha256(Uint8Array.from(atob(secret.replace('whsec_', '')), (c) => c.charCodeAt(0)), `${id}.${timestamp}.${body}`));
  // An old key's signature next to the right one, as during a key rotation.
  return call('POST', '/webhooks/resend', null, body + tamper, { 'svix-id': id, 'svix-timestamp': timestamp, 'svix-signature': `v1,${btoa('other')} v1,${signature}` });
}

describe('the complete workflow', () => {
  test('draft, verify, approve, send, confirm', async () => {
    const calls = stubFetch(happy());
    const operation = await drafted();
    const sender = { name: 'KwikQuote', email: SENDER.from_email, reply_to: SENDER.reply_to, address: SENDER.postal_address };
    expect(operation).toMatchObject({ type: 'email.send_message', status: 'VERIFIED', payload: { to: EMAIL, first_name: 'Tariro', subject: SUBJECT, text: TEXT, sender } });
    // The reviewer judges the subject too.
    expect(JSON.parse(calls[1].body.messages[1].content).MESSAGE).toContain(SUBJECT);
    await sweep(env);
    await drain();
    expect(calls.map((c) => c.host)).toEqual([GROQ, OPENROUTER]);

    await approve(operation);
    await drain();
    const [send, ...more] = calls.filter((c) => c.host === RESEND);
    expect(more).toHaveLength(0);
    const link = `https://app.test/api/v1/unsubscribe/${operation.id}`;
    expect(send.headers['Idempotency-Key']).toBe(operation.id);
    expect(send.body).toMatchObject({
      from: `KwikQuote <${SENDER.from_email}>`, to: [EMAIL], reply_to: SENDER.reply_to, subject: SUBJECT,
      headers: { 'List-Unsubscribe': `<${link}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      tags: [{ name: 'operation_id', value: operation.id }],
    });
    for (const part of [TEXT, SENDER.postal_address, link]) expect(send.body.text).toContain(part);

    // Accepted is not delivered, and neither is delayed.
    expect(await reload(operation)).toMatchObject({ status: 'EXECUTED', provider_ref: 're_1' });
    await webhook('sent');
    await webhook('delivery_delayed');
    expect(await reload(operation)).toMatchObject({ status: 'EXECUTED', provider_status: 'delivery_delayed' });
    await webhook('delivered');
    expect(await reload(operation)).toMatchObject({ status: 'CONFIRMED', provider_status: 'delivered' });
    const [conversation] = (await call('GET', '/prospects/conversations', owner.token)).body.conversations;
    expect(conversation).toMatchObject({ channel: 'email', subject: SUBJECT, contact_id: contactId });
    expect((await call('GET', `/prospects/${prospectId}`, owner.token)).body.prospect.status).toBe('contacted');
  });
});

describe('before anything is sent', () => {
  test('a draft needs an address, consent to email, no opt-out and a sender', async () => {
    const calls = stubFetch({});
    const code = async (id = contactId) => (await draft(owner.token, id)).body.code;
    const noEmail = await addContact({ phone: '+263771234567' });
    await consent({ whatsappOptIn: true, source: 'x' }, noEmail);
    expect(await code(noEmail)).toBe('NO_EMAIL');
    await call('PATCH', `/integrations/${integrationId}`, owner.token, { config: { ...SENDER, postal_address: '' } });
    expect(await code()).toBe('NO_SENDER');
    await consent({ emailOptIn: false });
    expect(await code()).toBe('NO_CONSENT');
    await consent({ doNotContact: true });
    expect(await code()).toBe('OPTED_OUT');
    expect(calls).toHaveLength(0);
  });

  test('consent to WhatsApp is not consent to email, and the reverse', async () => {
    await call('PATCH', `/prospects/contacts/${contactId}`, owner.token, { phone: '+263771234567' });
    expect((await call('POST', '/outreach/drafts', owner.token, { contactId, goal: 'x' })).body.code).toBe('NO_CONSENT');
    await consent({ emailOptIn: false, whatsappOptIn: true, source: 'x' });
    expect((await draft()).body.code).toBe('NO_CONSENT');
  });

  test.each([
    ['an invented price in the subject', 'Only $9 today', TEXT, ['facts_supported']],
    ['a placeholder in the subject', 'For [Company]', TEXT, ['no_placeholders']],
    ['a second header line', 'Hi\nBcc: x', TEXT, ['subject']],
    ['no subject', ' ', TEXT, ['subject']],
    ['an over-long message', SUBJECT, 'KwikQuote '.repeat(400), ['length']],
  ])('%s cannot be waved through', async (_name, subject, message, expected) => {
    stubFetch({ ...happy(), [GROQ]: drafts(subject, message) });
    const operation = await drafted();
    expect(operation.status).toBe('NEEDS_REVIEW');
    expect(failing(operation)).toEqual(expected);
    expect((await call('POST', `/operations/${operation.id}/resolve`, owner.token, { note: 'fine' })).body.code).toBe('CHECKS_FAILED');
  });

  test.each([{ from_name: 'A" <x@evil.example>, "B' }, { from_name: 'A\r\nBcc: x' }, { from_email: 'not-an-email' }, { postal_address: 'Line 1\nLine 2' }])('refuses the sender %o', async (bad) => {
    await call('PATCH', `/integrations/${integrationId}`, owner.token, { config: { ...SENDER, ...bad } });
    expect((await draft()).body.code).toBe('NO_SENDER');
  });

  test('editing the subject needs new checks and a new approval', async () => {
    stubFetch(happy());
    const operation = await drafted();
    const revised = await call('POST', `/operations/${operation.id}/revise`, owner.token, { subject: 'A demo?', text: TEXT });
    expect(revised.body.operation).toMatchObject({ status: 'DRAFT', payload: { subject: 'A demo?', text: TEXT } });
    await drain();
    expect((await approve(operation)).status).toBe(409);
    expect((await approve(await reload(operation))).status).toBe(200);
  });

  test('a message on one channel holds back the other', async () => {
    stubFetch(happy());
    await drafted();
    const second = await drafted();
    expect(failing(second)).toEqual(['no_duplicate_pending']);
    await call('PATCH', `/prospects/contacts/${contactId}`, owner.token, { phone: '+263771234567' });
    await consent({ whatsappOptIn: true, source: 'x' });
    await call('POST', '/integrations', owner.token, { provider: 'whatsapp', providerType: 'communication', name: 'W', config: { template_name: 'intro', template_language: 'en' } });
    stubFetch({ ...happy(), [GROQ]: () => chat({ message: 'KwikQuote here. Would a demo help?' }) });
    const { body } = await call('POST', '/outreach/drafts', owner.token, { contactId, goal: 'x' });
    await drain();
    const [other] = (await call('GET', `/operations?run_id=${body.run.id}`, owner.token)).body.operations;
    expect(failing(other)).toEqual(['no_duplicate_pending']);
  });
});

describe('sending', () => {
  test('duplicate and racing jobs send once', async () => {
    const { operation, sends } = await sendWith(
      async () => { await new Promise((r) => setTimeout(r, 30)); return Response.json({ id: 're_1' }); },
      async (op) => {
        jobs.push(...jobs, ...jobs);
        await Promise.all(Array.from({ length: 5 }, () => executeOperation(env, owner.tenantId, op.id)));
      },
    );
    expect(sends()).toHaveLength(1);
    expect(operation.status).toBe('EXECUTED');
  });

  test.each<[string, Handler]>([
    ['no answer', () => { throw new TypeError('reset'); }],
    ['a server error', () => new Response('{}', { status: 502 })],
    ['an answer without an id', () => Response.json({})],
    ['a key used before for other content', () => Response.json({ name: 'invalid_idempotent_request', message: 'x' }, { status: 409 })],
  ])('%s is never retried automatically', async (_name, resend) => {
    const { operation, sends } = await sendWith(resend);
    expect(operation).toMatchObject({ status: 'NEEDS_REVIEW', error: expect.stringContaining('may or may not have been sent; check Resend') });
    jobs.push({ type: 'operation.execute', tenantId: owner.tenantId, id: operation.id });
    await drain();
    await sweep(env);
    await drain();
    expect(sends()).toHaveLength(1);
  });

  test('a webhook settles a send whose response was lost', async () => {
    const { operation } = await sendWith(() => { throw new TypeError('reset'); });
    await webhook('delivered', { email_id: 're_lost', tags: { operation_id: operation.id } });
    expect(await reload(operation)).toMatchObject({ status: 'CONFIRMED', provider_ref: 're_lost' });
  });

  test('a webhook that beats our own bookkeeping is not lost', async () => {
    let id = '';
    const { operation } = await sendWith(
      async () => { await webhook('delivered', { email_id: 're_fast', tags: [{ name: 'operation_id', value: id }] }); return Response.json({ id: 're_fast' }); },
      async (op) => { id = op.id; },
    );
    expect(operation).toMatchObject({ status: 'CONFIRMED', provider_ref: 're_fast' });
  });

  test('a limit keeps the approval; a refusal is FAILED', async () => {
    const limited = await sendWith(() => Response.json({ name: 'daily_quota_exceeded', message: 'x' }, { status: 429 }));
    expect(limited).toMatchObject({ retried: 1, operation: { status: 'APPROVED', claimed_at: null } });
    await call('POST', `/operations/${limited.operation.id}/reject`, owner.token, {});
    const refused = await sendWith(() => Response.json({ message: 'The domain is not verified' }, { status: 403 }));
    expect(refused.operation).toMatchObject({ status: 'FAILED', error: 'Resend error 403: The domain is not verified' });
  });

  test.each<[string, () => Promise<unknown>]>([
    ['opted out', () => consent({ doNotContact: true })],
    ['opted out as another contact', async () => consent({ doNotContact: true }, await addContact({ email: EMAIL }))],
    ['withdrew consent', () => consent({ emailOptIn: false })],
    ['changed address', () => call('PATCH', `/prospects/contacts/${contactId}`, owner.token, { email: 'new@moyo.example' })],
    ['changed address, with new consent', async () => { await call('PATCH', `/prospects/contacts/${contactId}`, owner.token, { email: 'new@moyo.example' }); await consent({ emailOptIn: true, source: 'x' }); }],
    ['changed sender', () => call('PATCH', `/integrations/${integrationId}`, owner.token, { config: { ...SENDER, from_name: 'Someone Else' } })],
    ['another tenant’s account', async () => { env.EMAIL_TENANT_ID = 'someone-else'; }],
  ])('checks again just before sending: %s', async (_name, change) => {
    const { operation, sends } = await sendWith(accepted, change);
    expect(sends()).toHaveLength(0);
    expect(operation.status).toBe('NEEDS_REVIEW');
  });

  test.each(['', 'http://app.test', 'nonsense'])('without a usable public address (%s) nothing is sent', async (url) => {
    const before = env.PUBLIC_URL;
    try {
      const { operation, sends } = await sendWith(accepted, async () => { env.PUBLIC_URL = url; });
      expect(sends()).toHaveLength(0);
      expect(operation.error).toContain('not configured');
    } finally {
      env.PUBLIC_URL = before;
    }
  });

  test('a changed sender can be accepted by checking again', async () => {
    const { operation } = await sendWith(accepted, () => call('PATCH', `/integrations/${integrationId}`, owner.token, { config: { ...SENDER, from_name: 'KwikQuote Team' } }));
    expect(failing(operation)).toEqual(['sender_configured']);
    await call('POST', `/operations/${operation.id}/recheck`, owner.token, {});
    await drain();
    expect(await reload(operation)).toMatchObject({ status: 'VERIFIED', payload: { subject: SUBJECT, text: TEXT, sender: { name: 'KwikQuote Team' } } });
  });
});

describe('what Resend reports', () => {
  test('is ignored unless the signature, the time and the body are right', async () => {
    const { operation } = await sendWith(accepted);
    expect((await webhook('delivered', {}, { secret: `whsec_${btoa('wrong')}` })).status).toBe(403);
    expect((await webhook('delivered', {}, { age: 3600 })).status).toBe(403);
    expect((await webhook('delivered', {}, { tamper: ' ' })).status).toBe(403);
    expect((await call('POST', '/webhooks/resend', null, '{}')).status).toBe(403);
    expect((await call('POST', '/webhooks/resend', null, '{}', { 'svix-id': 'a', 'svix-timestamp': String(Math.floor(Date.now() / 1000)), 'svix-signature': 'v1,***' })).status).toBe(403);
    expect((await reload(operation)).status).toBe('EXECUTED');
    expect((await webhook('opened')).status).toBe(200);
  });

  test('a repeated delivery of the same event is applied once', async () => {
    await sendWith(accepted);
    await webhook('bounced', { bounce: { type: 'Permanent', message: 'No such user' } }, { id: 'msg_same' });
    await consent({ emailOptIn: true, source: 'Confirmed by phone' });
    expect((await webhook('bounced', { bounce: { type: 'Permanent' } }, { id: 'msg_same' })).status).toBe(200);
    expect((await contact()).email_opt_in_at).toBeTruthy();
  });

  test('a dead address fails the message and ends consent for it', async () => {
    const twin = await addContact({ email: EMAIL });
    await consent({ emailOptIn: true, source: 'x' }, twin);
    const { operation } = await sendWith(accepted);
    await webhook('bounced', { bounce: { type: 'Permanent', message: 'No such user' } });
    expect(await reload(operation)).toMatchObject({ status: 'FAILED', error: 'No such user' });
    for (const id of [contactId, twin]) expect(await contact(id)).toMatchObject({ email_opt_in_at: null, do_not_contact_at: null });
  });

  test('a temporary bounce fails the message but keeps consent', async () => {
    const { operation } = await sendWith(accepted);
    await webhook('bounced', { bounce: { type: 'Transient', message: 'Mailbox full' } });
    expect((await reload(operation)).status).toBe('FAILED');
    expect((await contact()).email_opt_in_at).toBeTruthy();
  });

  test('a spam complaint opts the person out', async () => {
    const { operation } = await sendWith(accepted);
    await webhook('delivered');
    await webhook('complained');
    expect(await reload(operation)).toMatchObject({ status: 'CONFIRMED', provider_status: 'complained' });
    expect((await contact()).do_not_contact_at).toBeTruthy();
    expect((await draft()).body.code).toBe('OPTED_OUT');
  });

  test('an event stored but not applied is finished by the sweeper', async () => {
    const { operation } = await sendWith(accepted);
    await db.prepare("INSERT INTO webhook_events (id, tenant_id, provider, event_key, provider_ref, kind, payload, created_at) VALUES ('stuck', ?, 'resend', 'stuck', 're_1', 'status', ?, '2020-01-01T00:00:00.000Z')")
      .bind(owner.tenantId, JSON.stringify({ status: 'delivered', operation_id: null, to: [EMAIL], dead_address: false, reason: null })).run();
    await sweep(env);
    expect((await reload(operation)).status).toBe('CONFIRMED');
  });

  test('WhatsApp cannot settle an email', async () => {
    const { operation } = await sendWith(() => { throw new TypeError('reset'); });
    env.WHATSAPP_TENANT_ID = owner.tenantId;
    const body = JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '1000' }, statuses: [{ id: 'wamid.x', status: 'delivered', biz_opaque_callback_data: operation.id }] } }] }] });
    const signature = `sha256=${toHex(await hmacSha256('test-app-secret', body))}`;
    expect((await call('POST', '/webhooks/whatsapp', null, body, { 'X-Hub-Signature-256': signature })).status).toBe(200);
    expect((await reload(operation)).status).toBe('NEEDS_REVIEW');
  });

  test('cannot touch another tenant', async () => {
    const { operation } = await sendWith(() => { throw new TypeError('reset'); });
    env.EMAIL_TENANT_ID = (await newOwner()).tenantId;
    expect((await webhook('complained', { tags: { operation_id: operation.id } })).status).toBe(200);
    expect((await reload(operation)).status).toBe('NEEDS_REVIEW');
    expect((await contact()).do_not_contact_at).toBeNull();
  });
});

describe('opting out', () => {
  const link = (id: string) => `/unsubscribe/${id}`;

  test('the link asks first, then stops both channels for everyone at that address', async () => {
    const { operation } = await sendWith(accepted);
    const twin = await addContact({ email: EMAIL, phone: '+263771234567' });
    await consent({ whatsappOptIn: true, source: 'x' }, twin);
    const other = await addContact({ email: 'someone@else.example' });
    // The contact moved on, but the link still belongs to the person we wrote to.
    await call('PATCH', `/prospects/contacts/${contactId}`, owner.token, { email: 'new@moyo.example' });

    const asked = await call('GET', link(operation.id));
    expect(asked).toMatchObject({ status: 200, body: expect.stringContaining('<form method="post">') });
    expect((await contact()).do_not_contact_at).toBeNull();

    for (let i = 0; i < 2; i++) expect((await call('POST', link(operation.id), null, 'List-Unsubscribe=One-Click')).status).toBe(200);
    for (const id of [contactId, twin]) expect((await contact(id)).do_not_contact_at).toBeTruthy();
    expect((await contact(other)).do_not_contact_at).toBeNull();
    expect((await call('POST', '/outreach/drafts', owner.token, { contactId: twin, goal: 'x' })).body.code).toBe('OPTED_OUT');
    const { body } = await call('GET', '/tenants/audit', owner.token);
    expect(JSON.stringify(body)).toContain('contact.opted_out');
  });

  test('an unknown link changes nothing', async () => {
    expect((await call('POST', link(crypto.randomUUID()))).status).toBe(404);
    expect((await call('POST', link(contactId))).status).toBe(404);
  });

  test('a draft that lost its address does not opt out contacts without one', async () => {
    stubFetch(happy());
    const bystander = await addContact({ phone: '+263771234567' });
    const { body } = await draft();
    await call('PATCH', `/prospects/contacts/${contactId}`, owner.token, { email: '' });
    await drain();
    const [operation] = (await call('GET', `/operations?run_id=${body.run.id}`, owner.token)).body.operations;
    expect(operation.payload.to).toBeNull();
    await call('POST', link(operation.id));
    expect((await contact(bystander)).do_not_contact_at).toBeNull();
  });

  test('cannot be lost by editing the address away, and a new address needs new consent', async () => {
    const employee = await addMember(owner, 'employee');
    const edit = (email: string) => call('PATCH', `/prospects/contacts/${contactId}`, employee.token, { email });
    expect((await edit(EMAIL)).body.contact.email_opt_in_at).toBeTruthy();
    expect((await edit('new@moyo.example')).body.contact).toMatchObject({ email_opt_in_at: null, email_opt_in_source: null });
    await consent({ doNotContact: true });
    expect((await edit(EMAIL)).status).toBe(403);
    const copy = await addContact({ email: 'new@moyo.example' });
    await consent({ emailOptIn: true, source: 'x' }, copy, employee.token);
    expect((await draft(owner.token, copy)).body.code).toBe('OPTED_OUT');
  });
});
