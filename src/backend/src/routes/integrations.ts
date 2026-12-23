import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { encodeBase64, decodeBase64 } from '../lib/base64';
import { encryptToken } from '../lib/token-crypto';
import { exchangeCodeForTokens } from '../services/oauth-exchange';
import type { AppEnv } from '../lib/types';

const integrationRoutes = new Hono<AppEnv>();

// Validation schemas
const createIntegrationSchema = z.object({
  provider: z.string(),
  providerType: z.enum(['social', 'advertising', 'analytics', 'communication', 'crm', 'other']),
  name: z.string().min(1).max(255),
  config: z.record(z.any()),
});

const connectAccountSchema = z.object({
  integrationId: z.string().uuid(),
  accountId: z.string(),
  accountName: z.string(),
  accountEmail: z.string().email().optional(),
  accessToken: z.string(),
  refreshToken: z.string().optional(),
  expiresAt: z.string().datetime().optional(),
  scopes: z.array(z.string()).optional(),
  metadata: z.record(z.any()).optional(),
});

// List integrations (D1)
integrationRoutes.get('/', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const integrations = await db.prepare('SELECT * FROM integrations WHERE tenant_id = ? ORDER BY created_at DESC').bind(tenantId).all();
  const accounts = await db
    .prepare("SELECT id, integration_id, provider, account_id, account_name, account_email, expires_at, scopes, created_at, CASE WHEN access_token IS NULL THEN NULL ELSE '[REDACTED]' END AS access_token, CASE WHEN refresh_token IS NULL THEN NULL ELSE '[REDACTED]' END AS refresh_token FROM connected_accounts WHERE tenant_id = ? ORDER BY created_at DESC")
    .bind(tenantId)
    .all();
  const grouped = new Map<string, unknown[]>();
  for (const account of accounts.results || []) {
    const row = account as { integration_id: string };
    grouped.set(row.integration_id, [...(grouped.get(row.integration_id) || []), account]);
  }
  return c.json({
    integrations: (integrations.results || []).map((integration: any) => ({
      ...integration,
      connected_accounts: grouped.get(integration.id) || [],
    })),
  });
});

// Connected accounts must be registered before /:id so it is not shadowed.
integrationRoutes.get('/accounts', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  try {
    const accounts = await db
      .prepare("SELECT a.id, a.integration_id, a.provider, a.account_id, a.account_name, a.account_email, a.expires_at, a.scopes, a.metadata, a.created_at, CASE WHEN a.access_token IS NULL THEN NULL ELSE '[REDACTED]' END AS access_token, CASE WHEN a.refresh_token IS NULL THEN NULL ELSE '[REDACTED]' END AS refresh_token, i.name AS integration_name, i.provider AS integration_provider, i.provider_type FROM connected_accounts a LEFT JOIN integrations i ON i.id = a.integration_id AND i.tenant_id = a.tenant_id WHERE a.tenant_id = ? ORDER BY a.created_at DESC")
      .bind(tenantId)
      .all();
    return c.json({
      accounts: (accounts.results || []).map((account: any) => ({
        ...account,
        integrations: account.integration_name
          ? { name: account.integration_name, provider: account.integration_provider, provider_type: account.provider_type }
          : null,
      })),
    });
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : 'Could not list accounts' }, 500);
  }
});

// Get integration (D1)
integrationRoutes.get('/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const id = c.req.param('id');
  const integration = await db.prepare('SELECT * FROM integrations WHERE id = ? AND tenant_id = ?').bind(id, tenantId).first();
  if (!integration) {
    return c.json({ error: 'Integration not found' }, 404);
  }
  const accounts = await db
    .prepare("SELECT id, provider, account_id, account_name, account_email, expires_at, scopes, created_at, CASE WHEN access_token IS NULL THEN NULL ELSE '[REDACTED]' END AS access_token, CASE WHEN refresh_token IS NULL THEN NULL ELSE '[REDACTED]' END AS refresh_token FROM connected_accounts WHERE integration_id = ? AND tenant_id = ? ORDER BY created_at DESC")
    .bind(id, tenantId)
    .all();
  return c.json({ integration: { ...integration, connected_accounts: accounts.results || [] } });
});

// Create integration (D1)
integrationRoutes.post('/', zValidator('json', createIntegrationSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const { provider, providerType, name, config } = c.req.valid('json');
  const id = crypto.randomUUID();
  await db
    .prepare("INSERT INTO integrations (id, tenant_id, provider, provider_type, name, config, status) VALUES (?, ?, ?, ?, ?, ?, 'disconnected')")
    .bind(id, tenantId, provider, providerType, name, JSON.stringify(config))
    .run();
  return c.json({ integration: await db.prepare('SELECT * FROM integrations WHERE id = ? AND tenant_id = ?').bind(id, tenantId).first() }, 201);
});

// Update integration (D1)
integrationRoutes.patch('/:id', zValidator('json', z.object({
  name: z.string().optional(),
  config: z.record(z.any()).optional(),
  status: z.enum(['connected', 'disconnected', 'error']).optional(),
})), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const updates = c.req.valid('json');
  const mapping: Record<string, unknown> = {
    name: updates.name,
    config: updates.config ? JSON.stringify(updates.config) : undefined,
    status: updates.status,
  };
  const keys = Object.keys(mapping).filter(key => mapping[key] !== undefined);
  if (!keys.length) {
    return c.json({ error: 'No fields to update' }, 400);
  }
  const result = await db
    .prepare(`UPDATE integrations SET ${keys.map(key => `${key} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?`)
    .bind(...keys.map(key => mapping[key]), c.req.param('id'), tenantId)
    .run();
  if (!result.meta.changes) {
    return c.json({ error: 'Integration not found' }, 404);
  }
  return c.json({ integration: await db.prepare('SELECT * FROM integrations WHERE id = ? AND tenant_id = ?').bind(c.req.param('id'), tenantId).first() });
});

// Delete integration (D1)
integrationRoutes.delete('/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const result = await db.prepare('DELETE FROM integrations WHERE id = ? AND tenant_id = ?').bind(c.req.param('id'), tenantId).run();
  if (!result.meta.changes) {
    return c.json({ error: 'Integration not found' }, 404);
  }
  return c.json({ success: true });
});

// Connect account (D1, tokens encrypted with AES-GCM)
integrationRoutes.post('/accounts', zValidator('json', connectAccountSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  if (!c.env.TOKEN_ENCRYPTION_KEY) {
    return c.json({ error: 'TOKEN_ENCRYPTION_KEY is not configured' }, 503);
  }

  const accountData = c.req.valid('json');
  const integration = await db
    .prepare('SELECT id, provider FROM integrations WHERE id = ? AND tenant_id = ?')
    .bind(accountData.integrationId, tenantId)
    .first<{ id: string; provider: string }>();
  if (!integration) {
    return c.json({ error: 'Integration not found' }, 404);
  }

  const accessToken = await encryptToken(accountData.accessToken, c.env.TOKEN_ENCRYPTION_KEY);
  const refreshToken = accountData.refreshToken
    ? await encryptToken(accountData.refreshToken, c.env.TOKEN_ENCRYPTION_KEY)
    : null;

  const accountId = crypto.randomUUID();
  await db.batch([
    db
      .prepare('INSERT INTO connected_accounts (id, tenant_id, integration_id, provider, account_id, account_name, account_email, access_token, refresh_token, expires_at, scopes, metadata) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(
        accountId,
        tenantId,
        accountData.integrationId,
        integration.provider,
        accountData.accountId,
        accountData.accountName,
        accountData.accountEmail ?? null,
        accessToken,
        refreshToken,
        accountData.expiresAt ?? null,
        accountData.scopes ? JSON.stringify(accountData.scopes) : null,
        accountData.metadata ? JSON.stringify(accountData.metadata) : null,
      ),
    db
      .prepare("UPDATE integrations SET status = 'connected', last_sync_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?")
      .bind(accountData.integrationId, tenantId),
  ]);

  return c.json(
    {
      account: await db
        .prepare("SELECT id, provider, account_id, account_name, account_email, expires_at, scopes, created_at, CASE WHEN access_token IS NULL THEN NULL ELSE '[REDACTED]' END AS access_token, CASE WHEN refresh_token IS NULL THEN NULL ELSE '[REDACTED]' END AS refresh_token FROM connected_accounts WHERE id = ? AND tenant_id = ?")
        .bind(accountId, tenantId)
        .first(),
    },
    201,
  );
});

// List connected accounts (D1, tokens never returned)
integrationRoutes.get('/accounts', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }

  try {
    const accounts = await db
      .prepare("SELECT a.id, a.integration_id, a.provider, a.account_id, a.account_name, a.account_email, a.expires_at, a.scopes, a.metadata, a.created_at, CASE WHEN a.access_token IS NULL THEN NULL ELSE '[REDACTED]' END AS access_token, CASE WHEN a.refresh_token IS NULL THEN NULL ELSE '[REDACTED]' END AS refresh_token, i.name AS integration_name, i.provider AS integration_provider, i.provider_type FROM connected_accounts a LEFT JOIN integrations i ON i.id = a.integration_id AND i.tenant_id = a.tenant_id WHERE a.tenant_id = ? ORDER BY a.created_at DESC")
      .bind(tenantId)
      .all();

    return c.json({
      accounts: (accounts.results || []).map((account: any) => ({
        ...account,
        integrations: account.integration_name
          ? { name: account.integration_name, provider: account.integration_provider, provider_type: account.provider_type }
          : null,
      })),
    });
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : 'Could not list accounts' }, 500);
  }
});

// Disconnect account (D1)
integrationRoutes.delete('/accounts/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const id = c.req.param('id');
  const account = await db
    .prepare('SELECT integration_id FROM connected_accounts WHERE id = ? AND tenant_id = ?')
    .bind(id, tenantId)
    .first<{ integration_id: string | null }>();
  if (!account) {
    return c.json({ error: 'Account not found' }, 404);
  }
  await db.prepare('DELETE FROM connected_accounts WHERE id = ? AND tenant_id = ?').bind(id, tenantId).run();
  const remaining = account.integration_id
    ? await db.prepare('SELECT id FROM connected_accounts WHERE integration_id = ? AND tenant_id = ? LIMIT 1').bind(account.integration_id, tenantId).first()
    : null;
  if (!remaining && account.integration_id) {
    await db
      .prepare("UPDATE integrations SET status = 'disconnected', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?")
      .bind(account.integration_id, tenantId)
      .run();
  }
  return c.json({ success: true });
});

// OAuth initiation endpoint (for platform OAuth flows)
integrationRoutes.get('/oauth/:provider/authorize', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const provider = c.req.param('provider');
  const integrationId = c.req.query('integration_id');

  // Build OAuth URL based on provider
  const oauthConfigs: Record<string, { authUrl: string; scopes: string[] }> = {
    facebook: {
      authUrl: 'https://www.facebook.com/v18.0/dialog/oauth',
      scopes: ['pages_show_list', 'pages_read_engagement', 'instagram_basic', 'instagram_content_publish'],
    },
    instagram: {
      authUrl: 'https://api.instagram.com/oauth/authorize',
      scopes: ['user_profile', 'user_media'],
    },
    google: {
      authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      scopes: ['https://www.googleapis.com/auth/analytics.readonly', 'https://www.googleapis.com/auth/webmasters.readonly'],
    },
    linkedin: {
      authUrl: 'https://www.linkedin.com/oauth/v2/authorization',
      scopes: ['r_liteprofile', 'r_emailaddress', 'w_member_social'],
    },
    tiktok: {
      authUrl: 'https://www.tiktok.com/v2/auth/authorize/',
      scopes: ['user.info.basic', 'video.upload', 'video.publish'],
    },
  };

  const config = oauthConfigs[provider];
  if (!config) {
    return c.json({ error: 'Unsupported provider' }, 400);
  }

  const env = c.env as unknown as Record<string, string | undefined>;
  const clientId = env[`${provider.toUpperCase()}_CLIENT_ID`];
  const redirectUri = env[`${provider.toUpperCase()}_REDIRECT_URI`];

  if (!clientId || !redirectUri) {
    return c.json({ error: 'Provider not configured' }, 500);
  }

  const state = encodeBase64(JSON.stringify({ tenantId, integrationId }));
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: config.scopes.join(' '),
    response_type: 'code',
    state,
  });

  return c.redirect(`${config.authUrl}?${params.toString()}`);
});

// OAuth callback
integrationRoutes.get('/oauth/:provider/callback', async (c) => {
  const provider = c.req.param('provider');
  const code = c.req.query('code');
  const state = c.req.query('state');
  const error = c.req.query('error');

  if (error) {
    return c.redirect(`${c.env.APP_URL}/integrations?error=${error}`);
  }

  if (!code || !state) {
    return c.redirect(`${c.env.APP_URL}/integrations?error=invalid_callback`);
  }

  try {
    const { tenantId, integrationId } = JSON.parse(decodeBase64(state));

    // Exchange the code for tokens, then store the credential encrypted.
    const db = c.env.WEBAURA_DB;
    if (!db || !c.env.TOKEN_ENCRYPTION_KEY) {
      return c.redirect(`${c.env.APP_URL}/integrations?error=not_configured`);
    }
    const integration = await db
      .prepare('SELECT id, provider FROM integrations WHERE id = ? AND tenant_id = ?')
      .bind(integrationId, tenantId)
      .first<{ id: string; provider: string }>();
    if (!integration) {
      return c.redirect(`${c.env.APP_URL}/integrations?error=integration_not_found`);
    }

    const tokenResponse = await exchangeCodeForTokens(provider, code, c.env as unknown as Record<string, string | undefined>);
    if (!tokenResponse.success) {
      return c.redirect(`${c.env.APP_URL}/integrations?error=token_exchange_failed`);
    }

    const encryptedAccessToken = await encryptToken(tokenResponse.accessToken, c.env.TOKEN_ENCRYPTION_KEY);
    const encryptedRefreshToken = tokenResponse.refreshToken
      ? await encryptToken(tokenResponse.refreshToken, c.env.TOKEN_ENCRYPTION_KEY)
      : null;

    await db.batch([
      db
        .prepare('INSERT INTO connected_accounts (id, tenant_id, integration_id, provider, account_id, account_name, access_token, refresh_token, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), tenantId, integrationId, integration.provider, provider + '-account', provider + ' account', encryptedAccessToken, encryptedRefreshToken, tokenResponse.expiresAt),
      db
        .prepare("UPDATE integrations SET status = 'connected', last_sync_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND tenant_id = ?")
        .bind(integrationId, tenantId),
    ]);

    return c.redirect(`${c.env.APP_URL}/integrations?success=true`);
  } catch (err) {
    return c.redirect(`${c.env.APP_URL}/integrations?error=callback_failed`);
  }
});



export { integrationRoutes };