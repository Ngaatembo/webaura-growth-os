import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { getSupabaseClient } from '../lib/supabase';

const integrationRoutes = new Hono<{ Bindings: { SUPABASE_URL: string; SUPABASE_ANON_KEY: string; SUPABASE_SERVICE_ROLE_KEY: string; JWT_SECRET: string } }>();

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

// List integrations
integrationRoutes.get('/', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const supabase = getSupabaseClient(c.env);

  const { data: integrations } = await supabase
    .from('integrations')
    .select('*, connected_accounts(*)')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false });

  return c.json({ integrations });
});

// Get integration
integrationRoutes.get('/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const id = c.req.param('id');
  const supabase = getSupabaseClient(c.env);

  const { data: integration } = await supabase
    .from('integrations')
    .select('*, connected_accounts(*)')
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .single();

  if (!integration) {
    return c.json({ error: 'Integration not found' }, 404);
  }

  return c.json({ integration });
});

// Create integration
integrationRoutes.post('/', zValidator('json', createIntegrationSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const { provider, providerType, name, config } = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  const { data: integration, error } = await supabase
    .from('integrations')
    .insert({
      tenant_id: tenantId,
      provider,
      provider_type: providerType,
      name,
      config,
      status: 'disconnected',
    })
    .select()
    .single();

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ integration }, 201);
});

// Update integration
integrationRoutes.patch('/:id', zValidator('json', z.object({
  name: z.string().optional(),
  config: z.record(z.any()).optional(),
  status: z.enum(['connected', 'disconnected', 'error']).optional(),
})), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const id = c.req.param('id');
  const updates = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  const { data: integration, error } = await supabase
    .from('integrations')
    .update(updates)
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .select()
    .single();

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ integration });
});

// Delete integration
integrationRoutes.delete('/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const id = c.req.param('id');
  const supabase = getSupabaseClient(c.env);

  const { error } = await supabase
    .from('integrations')
    .delete()
    .eq('id', id)
    .eq('tenant_id', tenantId);

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ success: true });
});

// Connect account
integrationRoutes.post('/accounts', zValidator('json', connectAccountSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const accountData = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  // Verify integration belongs to tenant
  const { data: integration } = await supabase
    .from('integrations')
    .select('id')
    .eq('id', accountData.integrationId)
    .eq('tenant_id', tenantId)
    .single();

  if (!integration) {
    return c.json({ error: 'Integration not found' }, 404);
  }

  // Encrypt tokens before storage (in production, use proper encryption)
  const encryptedAccessToken = Buffer.from(accountData.accessToken).toString('base64');
  const encryptedRefreshToken = accountData.refreshToken
    ? Buffer.from(accountData.refreshToken).toString('base64')
    : null;

  const { data: account, error } = await supabase
    .from('connected_accounts')
    .insert({
      tenant_id: tenantId,
      integration_id: accountData.integrationId,
      provider: 'manual', // Will be set from integration
      account_id: accountData.accountId,
      account_name: accountData.accountName,
      account_email: accountData.accountEmail,
      access_token: encryptedAccessToken,
      refresh_token: encryptedRefreshToken,
      expires_at: accountData.expiresAt,
      scopes: accountData.scopes,
      metadata: accountData.metadata,
    })
    .select()
    .single();

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  // Update integration status
  await supabase
    .from('integrations')
    .update({ status: 'connected', last_sync_at: new Date().toISOString() })
    .eq('id', accountData.integrationId);

  return c.json({ account }, 201);
});

// List connected accounts
integrationRoutes.get('/accounts', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const supabase = getSupabaseClient(c.env);

  const { data: accounts } = await supabase
    .from('connected_accounts')
    .select('*, integrations(name, provider, provider_type)')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false });

  // Don't return actual tokens
  const sanitizedAccounts = accounts?.map(a => ({
    ...a,
    access_token: '[REDACTED]',
    refresh_token: a.refresh_token ? '[REDACTED]' : null,
  })) || [];

  return c.json({ accounts: sanitizedAccounts });
});

// Disconnect account
integrationRoutes.delete('/accounts/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const id = c.req.param('id');
  const supabase = getSupabaseClient(c.env);

  const { data: account } = await supabase
    .from('connected_accounts')
    .select('integration_id')
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .single();

  if (!account) {
    return c.json({ error: 'Account not found' }, 404);
  }

  const { error } = await supabase
    .from('connected_accounts')
    .delete()
    .eq('id', id)
    .eq('tenant_id', tenantId);

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  // Check if any other accounts exist for this integration
  const { data: otherAccounts } = await supabase
    .from('connected_accounts')
    .select('id')
    .eq('integration_id', account.integration_id)
    .limit(1);

  if (!otherAccounts || otherAccounts.length === 0) {
    await supabase
      .from('integrations')
      .update({ status: 'disconnected' })
      .eq('id', account.integration_id);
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

  const clientId = c.env[`${provider.toUpperCase()}_CLIENT_ID`];
  const redirectUri = c.env[`${provider.toUpperCase()}_REDIRECT_URI`];

  if (!clientId || !redirectUri) {
    return c.json({ error: 'Provider not configured' }, 500);
  }

  const state = Buffer.from(JSON.stringify({ tenantId, integrationId })).toString('base64');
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
    const { tenantId, integrationId } = JSON.parse(Buffer.from(state, 'base64').toString());

    // Exchange code for tokens (provider-specific)
    const tokenResponse = await exchangeCodeForTokens(provider, code, c.env);

    if (!tokenResponse.success) {
      return c.redirect(`${c.env.APP_URL}/integrations?error=token_exchange_failed`);
    }

    // Save connected account
    const supabase = getSupabaseClient(c.env);

    const encryptedAccessToken = Buffer.from(tokenResponse.accessToken).toString('base64');
    const encryptedRefreshToken = tokenResponse.refreshToken
      ? Buffer.from(tokenResponse.refreshToken).toString('base64')
      : null;

    await supabase
      .from('connected_accounts')
      .insert({
        tenant_id: tenantId,
        integration_id: integrationId,
        provider,
        account_id: tokenResponse.accountId,
        account_name: tokenResponse.accountName,
        account_email: tokenResponse.accountEmail,
        access_token: encryptedAccessToken,
        refresh_token: encryptedRefreshToken,
        expires_at: tokenResponse.expiresAt,
        scopes: tokenResponse.scopes,
      });

    // Update integration status
    await supabase
      .from('integrations')
      .update({ status: 'connected', last_sync_at: new Date().toISOString() })
      .eq('id', integrationId);

    return c.redirect(`${c.env.APP_URL}/integrations?success=true`);
  } catch (err) {
    return c.redirect(`${c.env.APP_URL}/integrations?error=callback_failed`);
  }
});

// Helper function for token exchange (simplified)
async function exchangeCodeForTokens(provider: string, code: string, env: any) {
  // This would be implemented per provider with proper API calls
  // For now, returning mock structure
  return {
    success: true,
    accessToken: 'mock_access_token',
    refreshToken: 'mock_refresh_token',
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
    accountId: 'mock_account_id',
    accountName: 'Mock Account',
    accountEmail: 'mock@example.com',
    scopes: ['basic'],
  };
}

export { integrationRoutes };