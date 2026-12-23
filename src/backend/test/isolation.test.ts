import { beforeAll, describe, expect, test } from 'vitest';
import { TENANT_TABLES, TenantStore } from '../src/lib/d1';
import { handleQueue } from '../src/jobs';
import { app } from '../src/index';
import { type Account, addMember, call, db, env, newOwner } from './helpers';

// Tenant A owns one of everything. Tenant B is a full owner of another workspace
// and tries to reach each of A's records.
let a: Account;
let b: Account;
const ids: Record<string, string> = {};
const MARK = 'ZEBRA-SECRET';

async function snapshot(): Promise<string> {
  const rows = [];
  for (const table of Object.keys(TENANT_TABLES)) rows.push((await db.prepare(`SELECT * FROM ${table} WHERE tenant_id = ? ORDER BY id`).bind(a.tenantId).all()).results);
  rows.push((await db.prepare('SELECT * FROM tenants WHERE id = ?').bind(a.tenantId).all()).results);
  return JSON.stringify(rows);
}

beforeAll(async () => {
  a = await newOwner(`A ${MARK}`);
  b = await newOwner('B');
  const make = async (key: string, path: string, body: object, field: string) => {
    const response = await call('POST', path, a.token, body);
    expect(response.status, `${path} ${JSON.stringify(response.body)}`).toBe(201);
    ids[key] = response.body[field].id;
  };
  await call('POST', '/tenants/business-profile', a.token, { name: MARK });
  await make('prospect', '/prospects', { name: MARK }, 'prospect');
  await make('contact', '/prospects/contacts', { prospectId: ids.prospect, firstName: MARK, lastName: 'X', phone: '+263771234567' }, 'contact');
  await make('conversation', '/prospects/conversations', { contactId: ids.contact, channel: 'email' }, 'conversation');
  await make('message', '/prospects/messages', { conversationId: ids.conversation, direction: 'incoming', content: MARK }, 'message');
  await make('campaign', '/content/campaigns', { name: MARK }, 'campaign');
  await make('item', '/content/items', { title: MARK, contentType: 'post', platform: 'facebook', campaignId: ids.campaign }, 'item');
  await make('integration', '/integrations', { provider: 'facebook', providerType: 'social', name: MARK, config: {} }, 'integration');
  await make('account', '/integrations/accounts', { integrationId: ids.integration, accountId: '1', accountName: MARK, accessToken: 'EAAB-token' }, 'account');
  ids.member = (await addMember(a, 'employee')).userId;
  ids.membership = (await db.prepare('SELECT id FROM memberships WHERE user_id = ? AND tenant_id = ?').bind(ids.member, a.tenantId).first<string>('id'))!;
  const store = new TenantStore(db, a.tenantId);
  ids.run = await store.insert('agent_runs', { agent_key: 'sales', input: { note: MARK }, status: 'pending' });
  ids.operation = await store.insert('operations', {
    type: 'whatsapp.send_message', status: 'DRAFT', payload: { text: MARK }, payload_hash: 'hash', facts: {}, contact_id: ids.contact, idempotency_key: 'k', last_actor_type: 'agent',
  });
});

const targets = (): [string, string, object?][] => [
  ['GET', `/prospects/${ids.prospect}`],
  ['PATCH', `/prospects/${ids.prospect}`, { name: 'hacked' }],
  ['DELETE', `/prospects/${ids.prospect}`],
  ['PATCH', `/prospects/contacts/${ids.contact}`, { firstName: 'hacked' }],
  ['POST', `/prospects/contacts/${ids.contact}/consent`, { whatsappOptIn: true, source: 'x' }],
  ['GET', `/prospects/conversations/${ids.conversation}`],
  ['POST', '/prospects/messages', { conversationId: 'CONV', direction: 'incoming', content: 'hacked' }],
  ['POST', '/prospects/contacts', { prospectId: 'PROSPECT', firstName: 'x', lastName: 'y' }],
  ['POST', '/prospects/conversations', { contactId: 'CONTACT', channel: 'email' }],
  ['GET', `/content/campaigns/${ids.campaign}`],
  ['PATCH', `/content/campaigns/${ids.campaign}`, { name: 'hacked' }],
  ['DELETE', `/content/campaigns/${ids.campaign}`],
  ['GET', `/content/items/${ids.item}`],
  ['PATCH', `/content/items/${ids.item}`, { title: 'hacked' }],
  ['DELETE', `/content/items/${ids.item}`],
  ['POST', `/content/items/${ids.item}/approve`],
  ['POST', `/content/items/${ids.item}/schedule`, { scheduledAt: '2099-01-01T00:00:00Z' }],
  ['POST', '/content/items', { title: 'x', contentType: 'post', platform: 'x', campaignId: 'CAMPAIGN' }],
  ['GET', `/integrations/${ids.integration}`],
  ['PATCH', `/integrations/${ids.integration}`, { name: 'hacked' }],
  ['DELETE', `/integrations/${ids.integration}`],
  ['POST', `/integrations/${ids.integration}/sync`],
  ['POST', '/integrations/accounts', { integrationId: 'INTEGRATION', accountId: '2', accountName: 'x', accessToken: 'x' }],
  ['DELETE', `/integrations/accounts/${ids.account}`],
  ['PATCH', `/tenants/members/${ids.membership}`, { role: 'approver' }],
  ['DELETE', `/tenants/members/${ids.membership}`],
  ['GET', `/agents/runs/${ids.run}`],
  ['POST', '/outreach/drafts', { contactId: 'CONTACT', goal: 'x' }],
  ['GET', `/operations/${ids.operation}`],
  ['POST', `/operations/${ids.operation}/approve`, { payloadHash: 'hash' }],
  ['POST', `/operations/${ids.operation}/reject`, {}],
  ['POST', `/operations/${ids.operation}/revise`, { text: 'hacked' }],
  ['POST', `/operations/${ids.operation}/recheck`, {}],
  ['POST', `/operations/${ids.operation}/resolve`, { note: 'x' }],
];

describe('one tenant cannot reach another through the API', () => {
  test('every record route answers 404 and changes nothing', async () => {
    const before = await snapshot();
    for (const [method, path, body] of targets()) {
      const filled = body
        ? JSON.stringify(body).replace('"CONV"', `"${ids.conversation}"`).replace('"PROSPECT"', `"${ids.prospect}"`).replace('"CONTACT"', `"${ids.contact}"`).replace('"CAMPAIGN"', `"${ids.campaign}"`).replace('"INTEGRATION"', `"${ids.integration}"`)
        : undefined;
      const response = await call(method, path, b.token, filled);
      expect(response.status, `${method} ${path} -> ${JSON.stringify(response.body)}`).toBe(404);
      expect(JSON.stringify(response.body)).not.toContain(MARK);
    }
    expect(await snapshot()).toBe(before);
  });

  test('lists and reports never contain another tenant', async () => {
    const lists = ['/prospects', '/prospects?search=ZEBRA', '/prospects/contacts', `/prospects/contacts?prospectId=${ids.prospect}`, '/prospects/conversations', '/prospects/pipeline/summary',
      '/content/items', '/content/campaigns', '/content/calendar', '/integrations', '/integrations/accounts', '/agents/runs', '/operations', '/dashboard/stats', '/tenants', '/tenants/members',
      '/tenants/business-profile', '/tenants/ai-usage', '/tenants/audit'];
    for (const path of lists) {
      const mine = await call('GET', path, b.token);
      expect(mine.status, path).toBe(200);
      const text = JSON.stringify(mine.body);
      expect(text, path).not.toContain(MARK);
      for (const id of [...Object.values(ids), a.tenantId, a.userId]) expect(text, path).not.toContain(id);
    }
    expect((await call('GET', '/prospects', a.token)).body.prospects).toHaveLength(1);
  });

  // Adding a route forces a decision about how it is isolated.
  test('every registered route is covered here or listed as not tenant-scoped', () => {
    const exempt = [/^\/api\/v1\/auth\//, /^\/api\/v1\/webhooks\//, /^\/api\/v1\/unsubscribe\//, /^\/health$/, /\/oauth\/\*$/, /^\/api\/v1\/agents(\/models|\/run|\/:id)?$/, /\/ai-budget$/];
    const create = ['/api/v1/tenants', '/api/v1/tenants/members', '/api/v1/tenants/business-profile', '/api/v1/prospects', '/api/v1/content/campaigns', '/api/v1/integrations'];
    const covered = [...targets().map(([method, path]) => `${method} ${path}`),
      ...['', '/contacts', '/conversations', '/pipeline/summary'].map((path) => `GET /prospects${path}`),
      ...['/items', '/campaigns', '/calendar'].map((path) => `GET /content${path}`),
      ...['', '/accounts'].map((path) => `GET /integrations${path}`), 'GET /agents/runs', 'GET /operations', 'GET /dashboard/stats',
      ...['', '/members', '/business-profile', '/ai-usage', '/audit'].map((path) => `GET /tenants${path}`), 'PATCH /tenants'];
    const missing = app.routes
      .filter((route) => route.method !== 'ALL' && !exempt.some((pattern) => pattern.test(route.path)) && !(route.method === 'POST' && create.includes(route.path)))
      .filter((route) => {
        const pattern = new RegExp(`^${route.method} ${route.path.replace('/api/v1', '').replace(/:[^/]+/g, '[^/]+')}$`);
        return !covered.some((entry) => pattern.test(entry));
      })
      .map((route) => `${route.method} ${route.path}`);
    expect([...new Set(missing)]).toEqual([]);
  });

  test('a token naming a tenant you do not belong to is refused', async () => {
    const { signToken } = await import('../src/lib/auth');
    const session = await db.prepare('SELECT id FROM sessions WHERE user_id = ?').bind(b.userId).first<string>('id');
    const forged = await signToken(env, b.userId, session!, a.tenantId);
    expect((await call('GET', '/prospects', forged)).status).toBe(403);
    expect((await call('POST', '/auth/switch-tenant', b.token, { tenantId: a.tenantId })).status).toBe(403);
  });

  test('tokens are stored encrypted, never returned, and bound to their row', async () => {
    const stored = await db.prepare('SELECT access_token FROM connected_accounts WHERE id = ?').bind(ids.account).first<string>('access_token');
    expect(stored).toMatch(/^v1\./);
    for (const path of ['/integrations', '/integrations/accounts', `/integrations/${ids.integration}`]) expect(JSON.stringify((await call('GET', path, a.token)).body)).not.toContain('access_token');
    const { decryptToken } = await import('../src/lib/crypto');
    expect(await decryptToken(env.TOKEN_ENCRYPTION_KEY, stored!, `${a.tenantId}:${ids.account}:access_token`)).toBe('EAAB-token');
    await expect(decryptToken(env.TOKEN_ENCRYPTION_KEY, stored!, `${b.tenantId}:${ids.account}:access_token`)).rejects.toThrow();
  });
});

describe('one tenant cannot reach another below the API', () => {
  test('the store ignores rows of other tenants in every operation', async () => {
    const store = new TenantStore(db, b.tenantId);
    const before = await snapshot();
    expect(await store.get('prospects', ids.prospect)).toBeNull();
    expect(await store.update('prospects', ids.prospect, { name: 'x' })).toBe(false);
    expect(await store.remove('prospects', ids.prospect)).toBe(false);
    expect(await store.count('prospects')).toBe(0);
    expect(await snapshot()).toBe(before);
  });

  test('the store has no way to express raw SQL or another tenant', async () => {
    const store = new TenantStore(db, b.tenantId);
    await expect(store.select('prospects', { where: { "name = 'x' OR 1=1 --": 'x' } })).rejects.toThrow('Unknown column');
    await expect(store.select('prospects', { where: { tenant_id: a.tenantId } })).rejects.toThrow('tenant_id cannot be filtered');
    await expect(store.select('prospects', { orderBy: 'id; DROP TABLE prospects' })).rejects.toThrow('Unknown column');
    await expect(store.select('users' as any)).rejects.toThrow('Unknown tenant table');
    await expect(store.insert('prospects', { name: 'x', tenant_id: a.tenantId })).rejects.toThrow('not writable');
    await expect(store.select('prospects', { where: { name: { op: '= 1 OR 1' as any, value: 1 } } })).rejects.toThrow('Unknown operator');
    expect(await store.select('prospects', { search: { columns: ['name'], text: "%' OR 1=1 --" } })).toEqual([]);
    expect(() => new TenantStore(db, "' OR 1=1")).toThrow('Invalid tenant');
  });

  test('the database itself rejects references into another tenant and tenant changes', async () => {
    const insert = db.prepare("INSERT INTO contacts (id, tenant_id, prospect_id, first_name, last_name) VALUES ('evil', ?, ?, 'x', 'y')").bind(b.tenantId, ids.prospect);
    await expect(insert.run()).rejects.toThrow('CROSS_TENANT_REFERENCE');
    for (const table of ['prospects', 'contacts', 'content_items', 'operations', 'agent_runs', 'connected_accounts', 'integrations', 'memberships']) {
      await expect(db.prepare(`UPDATE ${table} SET tenant_id = ? WHERE tenant_id = ?`).bind(b.tenantId, a.tenantId).run(), table).rejects.toThrow('TENANT_IMMUTABLE');
    }
  });

  test('a job naming the wrong tenant does nothing', async () => {
    const before = await snapshot();
    const run = (type: any, id: string) =>
      handleQueue({ messages: [{ body: { type, tenantId: b.tenantId, id }, attempts: 1, ack() {}, retry() { throw new Error('retried'); } }] } as any, env);
    await run('agent.run', ids.run);
    await run('operation.verify', ids.operation);
    await run('operation.execute', ids.operation);
    expect(await snapshot()).toBe(before);
  });
});
