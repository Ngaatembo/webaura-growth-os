import { Hono } from 'hono';
import { z } from 'zod';
import { audit } from '../lib/audit';
import { requireCapability, requireTenant } from '../lib/auth';
import { encryptToken } from '../lib/crypto';
import type { Row, TenantStore } from '../lib/d1';
import { date, id as idField, jsonObject, optionalEmail, required, text } from '../lib/fields';
import { AppError, parseBody } from '../lib/http';
import type { AppEnv } from '../lib/types';

export const integrationRoutes = new Hono<AppEnv>();
integrationRoutes.use('*', requireTenant);

// Config is readable by every member, so credentials must not end up in it.
const config = jsonObject.refine(
  (value) => !Object.keys(value).some((key) => /token|secret|password|api[-_]?key|credential/i.test(key)),
  'must not contain credentials; use a connected account or a Worker secret',
);

async function withAccounts(store: TenantStore, integrations: Row[]): Promise<Row[]> {
  // The store drops token columns from every read.
  const accounts = await store.select('connected_accounts', { limit: 1000 });
  return integrations.map((row) => ({ ...row, connected_accounts: accounts.filter((account) => account.integration_id === row.id) }));
}

async function load(store: TenantStore, id: string): Promise<Row> {
  const integration = await store.get('integrations', id);
  if (!integration) throw new AppError(404, 'Integration not found');
  return (await withAccounts(store, [integration]))[0];
}

integrationRoutes.get('/', async (c) => {
  const { store } = c.get('tenant');
  return c.json({ integrations: await withAccounts(store, await store.select('integrations')) });
});

integrationRoutes.post('/', requireCapability('integrations.manage'), async (c) => {
  const { store, id: tenantId } = c.get('tenant');
  const input = await parseBody(
    c,
    z.object({ provider: required(50).transform((value) => value.toLowerCase()), provider_type: z.enum(['social', 'advertising', 'analytics', 'communication', 'crm', 'other']), name: required(255), config: config.default({}) }),
  );
  if (await store.selectOne('integrations', { provider: input.provider })) throw new AppError(409, 'This integration already exists');
  const id = await store.insert('integrations', { ...input, status: 'disconnected' });
  await audit(c.env.WEBAURA_DB, tenantId, { type: 'user', id: c.get('user').id }, 'integration.created', { type: 'integration', id }, { provider: input.provider });
  return c.json({ integration: await load(store, id) }, 201);
});

integrationRoutes.get('/accounts', async (c) => c.json({ accounts: await c.get('tenant').store.select('connected_accounts') }));

integrationRoutes.post('/accounts', requireCapability('integrations.manage'), async (c) => {
  const { store, id: tenantId } = c.get('tenant');
  const input = await parseBody(
    c,
    z.object({
      integration_id: idField,
      account_id: required(255),
      account_name: required(255),
      account_email: optionalEmail,
      access_token: required(8192),
      refresh_token: text(8192),
      expires_at: date,
      scopes: z.array(z.string().max(255)).max(100).optional(),
      metadata: config.optional(),
    }),
  );
  const integration = await store.get('integrations', input.integration_id);
  if (!integration) throw new AppError(404, 'Integration not found');
  const id = crypto.randomUUID();
  const seal = (token: string, column: string) => encryptToken(c.env.TOKEN_ENCRYPTION_KEY, token, `${tenantId}:${id}:${column}`);
  await store.batch([
    store.insertStatement(
      'connected_accounts',
      {
        ...input,
        provider: integration.provider,
        access_token: await seal(input.access_token, 'access_token'),
        refresh_token: input.refresh_token ? await seal(input.refresh_token, 'refresh_token') : null,
      },
      id,
    ),
    store.updateStatement('integrations', integration.id, { status: 'connected' }),
  ]);
  await audit(c.env.WEBAURA_DB, tenantId, { type: 'user', id: c.get('user').id }, 'integration.account_connected', { type: 'connected_account', id }, { provider: integration.provider });
  return c.json({ account: await store.get('connected_accounts', id) }, 201);
});

integrationRoutes.delete('/accounts/:id', requireCapability('integrations.manage'), async (c) => {
  const { store, id: tenantId } = c.get('tenant');
  const account = await store.get('connected_accounts', c.req.param('id'));
  if (!account) throw new AppError(404, 'Account not found');
  await store.remove('connected_accounts', account.id);
  if (account.integration_id && !(await store.count('connected_accounts', { integration_id: account.integration_id }))) {
    await store.update('integrations', account.integration_id, { status: 'disconnected' });
  }
  await audit(c.env.WEBAURA_DB, tenantId, { type: 'user', id: c.get('user').id }, 'integration.account_removed', { type: 'connected_account', id: account.id });
  return c.json({ success: true });
});

// The previous version stored made-up tokens here. Until a real, signed and
// single-use OAuth flow exists, say so.
integrationRoutes.all('/oauth/*', () => {
  throw new AppError(501, 'Connecting accounts through the provider is not available yet', 'NOT_IMPLEMENTED');
});

integrationRoutes.get('/:id', async (c) => c.json({ integration: await load(c.get('tenant').store, c.req.param('id')) }));

// Connection status follows real accounts, so it cannot be set by hand.
integrationRoutes.patch('/:id', requireCapability('integrations.manage'), async (c) => {
  const { store, id: tenantId } = c.get('tenant');
  const input = await parseBody(c, z.object({ name: required(255).optional(), config: config.optional() }));
  if (!(await store.update('integrations', c.req.param('id'), input))) throw new AppError(404, 'Integration not found');
  await audit(c.env.WEBAURA_DB, tenantId, { type: 'user', id: c.get('user').id }, 'integration.updated', { type: 'integration', id: c.req.param('id') }, { fields: Object.keys(input) });
  return c.json({ integration: await load(store, c.req.param('id')) });
});

integrationRoutes.delete('/:id', requireCapability('integrations.manage'), async (c) => {
  const { store, id: tenantId } = c.get('tenant');
  if (!(await store.remove('integrations', c.req.param('id')))) throw new AppError(404, 'Integration not found');
  await audit(c.env.WEBAURA_DB, tenantId, { type: 'user', id: c.get('user').id }, 'integration.deleted', { type: 'integration', id: c.req.param('id') });
  return c.json({ success: true });
});

integrationRoutes.post('/:id/sync', requireCapability('integrations.manage'), async (c) => {
  await load(c.get('tenant').store, c.req.param('id'));
  throw new AppError(501, 'Syncing is not available yet', 'NOT_IMPLEMENTED');
});
