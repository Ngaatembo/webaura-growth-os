import type { Env } from '../lib/types';
import { getSupabaseClient } from '../lib/supabase';
import { encodeBase64, decodeBase64 } from '../lib/base64';

export interface ConnectorConfig {
  provider: string;
  providerType: 'social' | 'advertising' | 'analytics' | 'communication' | 'crm' | 'cms' | 'ecommerce' | 'other';
  name: string;
  authType: 'oauth2' | 'api_key' | 'basic' | 'bearer';
  oauthConfig?: OAuthConfig;
  apiConfig?: ApiConfig;
  scopes: string[];
  capabilities: ConnectorCapabilities;
  rateLimits: RateLimitConfig;
  webhookSupport: boolean;
}

export interface OAuthConfig {
  authorizationUrl: string;
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scopes: string[];
  pkce: boolean;
  stateParameter: boolean;
}

export interface ApiConfig {
  baseUrl: string;
  authHeader: string;
  authPrefix?: string;
  endpoints: Record<string, ApiEndpoint>;
}

export interface ApiEndpoint {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  description: string;
  requiresAuth: boolean;
  rateLimited: boolean;
}

export interface ConnectorCapabilities {
  read: string[];
  write: string[];
  webhooks: string[];
  realtime: boolean;
}

export interface RateLimitConfig {
  requestsPerWindow: number;
  windowMs: number;
  burstAllowance?: number;
}

// Shape of a `connected_accounts` row as returned by Supabase (snake_case).
export interface ConnectedAccount {
  id: string;
  tenant_id: string;
  integration_id: string;
  provider: string;
  account_id: string;
  account_name: string;
  account_email?: string;
  access_token: string;
  refresh_token?: string;
  expires_at?: string;
  scopes: string[];
  metadata: Record<string, any>;
  status: 'active' | 'expired' | 'revoked' | 'error';
  last_sync_at?: string;
  last_error?: string;
}

// Caller-supplied fields when connecting an account (camelCase API surface).
export interface ConnectAccountInput {
  accountId?: string;
  accountName?: string;
  accountEmail?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: string;
  scopes?: string[];
  metadata?: Record<string, any>;
}

export class ConnectorRegistry {
  private connectors: Map<string, ConnectorConfig> = new Map();
  private env: Env;

  constructor(env: Env) {
    this.env = env;
    this.registerBuiltinConnectors();
  }

  private registerBuiltinConnectors() {
    // Facebook / Meta
    this.registerConnector({
      provider: 'facebook',
      providerType: 'social',
      name: 'Facebook Pages',
      authType: 'oauth2',
      oauthConfig: {
        authorizationUrl: 'https://www.facebook.com/v18.0/dialog/oauth',
        tokenUrl: 'https://graph.facebook.com/v18.0/oauth/access_token',
        clientId: this.env.FACEBOOK_CLIENT_ID || '',
        clientSecret: this.env.FACEBOOK_CLIENT_SECRET || '',
        redirectUri: this.env.FACEBOOK_REDIRECT_URI || '',
        scopes: [
          'pages_show_list',
          'pages_read_engagement',
          'pages_manage_posts',
          'pages_manage_metadata',
          'instagram_basic',
          'instagram_content_publish',
          'instagram_manage_insights',
        ],
        pkce: true,
        stateParameter: true,
      },
      scopes: [
        'pages_show_list',
        'pages_read_engagement',
        'pages_manage_posts',
        'instagram_basic',
        'instagram_content_publish',
      ],
      capabilities: {
        read: ['pages', 'posts', 'insights', 'comments', 'messages'],
        write: ['posts', 'comments', 'messages'],
        webhooks: ['page_feed', 'page_messages', 'instagram_comments'],
        realtime: false,
      },
      rateLimits: {
        requestsPerWindow: 200,
        windowMs: 3600000, // 1 hour
        burstAllowance: 50,
      },
      webhookSupport: true,
    });

    // Instagram
    this.registerConnector({
      provider: 'instagram',
      providerType: 'social',
      name: 'Instagram Business',
      authType: 'oauth2',
      oauthConfig: {
        authorizationUrl: 'https://api.instagram.com/oauth/authorize',
        tokenUrl: 'https://api.instagram.com/oauth/access_token',
        clientId: this.env.INSTAGRAM_CLIENT_ID || '',
        clientSecret: this.env.INSTAGRAM_CLIENT_SECRET || '',
        redirectUri: this.env.INSTAGRAM_REDIRECT_URI || '',
        scopes: ['user_profile', 'user_media', 'instagram_business_basic'],
        pkce: false,
        stateParameter: true,
      },
      scopes: ['user_profile', 'user_media'],
      capabilities: {
        read: ['profile', 'media', 'insights', 'comments'],
        write: ['media', 'comments'],
        webhooks: ['media_created', 'comment_added'],
        realtime: false,
      },
      rateLimits: {
        requestsPerWindow: 200,
        windowMs: 3600000,
      },
      webhookSupport: true,
    });

    // LinkedIn
    this.registerConnector({
      provider: 'linkedin',
      providerType: 'social',
      name: 'LinkedIn Organization',
      authType: 'oauth2',
      oauthConfig: {
        authorizationUrl: 'https://www.linkedin.com/oauth/v2/authorization',
        tokenUrl: 'https://www.linkedin.com/oauth/v2/accessToken',
        clientId: this.env.LINKEDIN_CLIENT_ID || '',
        clientSecret: this.env.LINKEDIN_CLIENT_SECRET || '',
        redirectUri: this.env.LINKEDIN_REDIRECT_URI || '',
        scopes: [
          'r_liteprofile',
          'r_emailaddress',
          'w_member_social',
          'r_organization_social',
          'w_organization_social',
        ],
        pkce: true,
        stateParameter: true,
      },
      scopes: ['r_liteprofile', 'r_emailaddress', 'w_member_social'],
      capabilities: {
        read: ['profile', 'posts', 'analytics', 'followers'],
        write: ['posts', 'comments'],
        webhooks: ['post_created', 'comment_added'],
        realtime: false,
      },
      rateLimits: {
        requestsPerWindow: 100,
        windowMs: 86400000, // 24 hours
      },
      webhookSupport: true,
    });

    // Twitter/X
    this.registerConnector({
      provider: 'twitter',
      providerType: 'social',
      name: 'Twitter/X',
      authType: 'oauth2',
      oauthConfig: {
        authorizationUrl: 'https://twitter.com/i/oauth2/authorize',
        tokenUrl: 'https://api.twitter.com/2/oauth2/token',
        clientId: this.env.TWITTER_CLIENT_ID || '',
        clientSecret: this.env.TWITTER_CLIENT_SECRET || '',
        redirectUri: this.env.TWITTER_REDIRECT_URI || '',
        scopes: [
          'tweet.read',
          'tweet.write',
          'users.read',
          'offline.access',
          'media.write',
        ],
        pkce: true,
        stateParameter: true,
      },
      scopes: ['tweet.read', 'tweet.write', 'users.read'],
      capabilities: {
        read: ['tweets', 'users', 'timeline', 'mentions'],
        write: ['tweets', 'media', 'retweets', 'likes'],
        webhooks: ['tweet_created', 'mention', 'direct_message'],
        realtime: true,
      },
      rateLimits: {
        requestsPerWindow: 300,
        windowMs: 900000, // 15 minutes
      },
      webhookSupport: true,
    });

    // TikTok
    this.registerConnector({
      provider: 'tiktok',
      providerType: 'social',
      name: 'TikTok',
      authType: 'oauth2',
      oauthConfig: {
        authorizationUrl: 'https://www.tiktok.com/v2/auth/authorize/',
        tokenUrl: 'https://open.tiktokapis.com/v2/oauth/token/',
        clientId: this.env.TIKTOK_CLIENT_ID || '',
        clientSecret: this.env.TIKTOK_CLIENT_SECRET || '',
        redirectUri: this.env.TIKTOK_REDIRECT_URI || '',
        scopes: [
          'user.info.basic',
          'video.upload',
          'video.publish',
          'video.list',
        ],
        pkce: true,
        stateParameter: true,
      },
      scopes: ['user.info.basic', 'video.upload', 'video.publish'],
      capabilities: {
        read: ['profile', 'videos', 'analytics'],
        write: ['videos'],
        webhooks: ['video_published', 'video_failed'],
        realtime: false,
      },
      rateLimits: {
        requestsPerWindow: 1000,
        windowMs: 86400000,
      },
      webhookSupport: true,
    });

    // Google Analytics
    this.registerConnector({
      provider: 'google_analytics',
      providerType: 'analytics',
      name: 'Google Analytics 4',
      authType: 'oauth2',
      oauthConfig: {
        authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
        tokenUrl: 'https://oauth2.googleapis.com/token',
        clientId: this.env.GOOGLE_CLIENT_ID || '',
        clientSecret: this.env.GOOGLE_CLIENT_SECRET || '',
        redirectUri: this.env.GOOGLE_REDIRECT_URI || '',
        scopes: [
          'https://www.googleapis.com/auth/analytics.readonly',
          'https://www.googleapis.com/auth/analytics.edit',
        ],
        pkce: true,
        stateParameter: true,
      },
      scopes: ['https://www.googleapis.com/auth/analytics.readonly'],
      capabilities: {
        read: ['properties', 'reports', 'realtime', 'audiences'],
        write: ['custom_dimensions', 'conversions'],
        webhooks: [],
        realtime: true,
      },
      rateLimits: {
        requestsPerWindow: 10000,
        windowMs: 86400000,
      },
      webhookSupport: false,
    });

    // Google Search Console
    this.registerConnector({
      provider: 'google_search_console',
      providerType: 'analytics',
      name: 'Google Search Console',
      authType: 'oauth2',
      oauthConfig: {
        authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
        tokenUrl: 'https://oauth2.googleapis.com/token',
        clientId: this.env.GOOGLE_CLIENT_ID || '',
        clientSecret: this.env.GOOGLE_CLIENT_SECRET || '',
        redirectUri: this.env.GOOGLE_REDIRECT_URI || '',
        scopes: [
          'https://www.googleapis.com/auth/webmasters.readonly',
          'https://www.googleapis.com/auth/webmasters',
        ],
        pkce: true,
        stateParameter: true,
      },
      scopes: ['https://www.googleapis.com/auth/webmasters.readonly'],
      capabilities: {
        read: ['sites', 'sitemaps', 'search_analytics', 'inspection'],
        write: ['sitemaps', 'inspection'],
        webhooks: [],
        realtime: false,
      },
      rateLimits: {
        requestsPerWindow: 1000,
        windowMs: 86400000,
      },
      webhookSupport: false,
    });

    // Google Ads
    this.registerConnector({
      provider: 'google_ads',
      providerType: 'advertising',
      name: 'Google Ads',
      authType: 'oauth2',
      oauthConfig: {
        authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
        tokenUrl: 'https://oauth2.googleapis.com/token',
        clientId: this.env.GOOGLE_CLIENT_ID || '',
        clientSecret: this.env.GOOGLE_CLIENT_SECRET || '',
        redirectUri: this.env.GOOGLE_REDIRECT_URI || '',
        scopes: [
          'https://www.googleapis.com/auth/adwords',
        ],
        pkce: true,
        stateParameter: true,
      },
      scopes: ['https://www.googleapis.com/auth/adwords'],
      capabilities: {
        read: ['campaigns', 'ad_groups', 'ads', 'keywords', 'reports', 'billing'],
        write: ['campaigns', 'ad_groups', 'ads', 'keywords', 'budgets'],
        webhooks: [],
        realtime: false,
      },
      rateLimits: {
        requestsPerWindow: 10000,
        windowMs: 86400000,
      },
      webhookSupport: false,
    });

    // Meta Ads (Facebook/Instagram Ads)
    this.registerConnector({
      provider: 'meta_ads',
      providerType: 'advertising',
      name: 'Meta Ads (Facebook/Instagram)',
      authType: 'oauth2',
      oauthConfig: {
        authorizationUrl: 'https://www.facebook.com/v18.0/dialog/oauth',
        tokenUrl: 'https://graph.facebook.com/v18.0/oauth/access_token',
        clientId: this.env.FACEBOOK_CLIENT_ID || '',
        clientSecret: this.env.FACEBOOK_CLIENT_SECRET || '',
        redirectUri: this.env.FACEBOOK_REDIRECT_URI || '',
        scopes: [
          'ads_management',
          'ads_read',
          'business_management',
          'pages_show_list',
        ],
        pkce: true,
        stateParameter: true,
      },
      scopes: ['ads_management', 'ads_read', 'business_management'],
      capabilities: {
        read: ['campaigns', 'ad_sets', 'ads', 'insights', 'audiences', 'pixel'],
        write: ['campaigns', 'ad_sets', 'ads', 'audiences', 'pixel'],
        webhooks: ['campaign_update', 'ad_update', 'lead'],
        realtime: false,
      },
      rateLimits: {
        requestsPerWindow: 200,
        windowMs: 3600000,
      },
      webhookSupport: true,
    });

    // WhatsApp Business
    this.registerConnector({
      provider: 'whatsapp',
      providerType: 'communication',
      name: 'WhatsApp Business Cloud API',
      authType: 'bearer',
      apiConfig: {
        baseUrl: 'https://graph.facebook.com/v18.0',
        authHeader: 'Authorization',
        authPrefix: 'Bearer',
        endpoints: {
          sendMessage: {
            method: 'POST',
            path: '/{phone_number_id}/messages',
            description: 'Send a message',
            requiresAuth: true,
            rateLimited: true,
          },
          getTemplates: {
            method: 'GET',
            path: '/{business_account_id}/message_templates',
            description: 'Get message templates',
            requiresAuth: true,
            rateLimited: true,
          },
          createTemplate: {
            method: 'POST',
            path: '/{business_account_id}/message_templates',
            description: 'Create message template',
            requiresAuth: true,
            rateLimited: true,
          },
          getPhoneNumbers: {
            method: 'GET',
            path: '/{business_account_id}/phone_numbers',
            description: 'Get phone numbers',
            requiresAuth: true,
            rateLimited: true,
          },
        },
      },
      scopes: [],
      capabilities: {
        read: ['messages', 'templates', 'phone_numbers', 'analytics'],
        write: ['messages', 'templates'],
        webhooks: ['message_received', 'message_sent', 'template_status'],
        realtime: true,
      },
      rateLimits: {
        requestsPerWindow: 1000,
        windowMs: 60000, // 1 minute
      },
      webhookSupport: true,
    });

    // Shopify
    this.registerConnector({
      provider: 'shopify',
      providerType: 'ecommerce',
      name: 'Shopify',
      authType: 'oauth2',
      oauthConfig: {
        authorizationUrl: 'https://{shop}.myshopify.com/admin/oauth/authorize',
        tokenUrl: 'https://{shop}.myshopify.com/admin/oauth/access_token',
        clientId: this.env.SHOPIFY_CLIENT_ID || '',
        clientSecret: this.env.SHOPIFY_CLIENT_SECRET || '',
        redirectUri: this.env.SHOPIFY_REDIRECT_URI || '',
        scopes: [
          'read_products',
          'write_products',
          'read_orders',
          'write_orders',
          'read_customers',
          'write_customers',
          'read_analytics',
        ],
        pkce: false,
        stateParameter: true,
      },
      scopes: ['read_products', 'read_orders', 'read_customers'],
      capabilities: {
        read: ['products', 'orders', 'customers', 'analytics', 'collections'],
        write: ['products', 'orders', 'customers', 'collections'],
        webhooks: ['orders/create', 'orders/updated', 'customers/create', 'products/create'],
        realtime: false,
      },
      rateLimits: {
        requestsPerWindow: 2000,
        windowMs: 60000,
      },
      webhookSupport: true,
    });

    // WordPress
    this.registerConnector({
      provider: 'wordpress',
      providerType: 'cms',
      name: 'WordPress',
      authType: 'oauth2',
      oauthConfig: {
        authorizationUrl: 'https://public-api.wordpress.com/oauth2/authorize',
        tokenUrl: 'https://public-api.wordpress.com/oauth2/token',
        clientId: this.env.WORDPRESS_CLIENT_ID || '',
        clientSecret: this.env.WORDPRESS_CLIENT_SECRET || '',
        redirectUri: this.env.WORDPRESS_REDIRECT_URI || '',
        scopes: ['global', 'sites', 'media'],
        pkce: false,
        stateParameter: true,
      },
      scopes: ['global', 'sites'],
      capabilities: {
        read: ['posts', 'pages', 'media', 'comments', 'users', 'stats'],
        write: ['posts', 'pages', 'media', 'comments'],
        webhooks: ['post.published', 'comment.created'],
        realtime: false,
      },
      rateLimits: {
        requestsPerWindow: 1000,
        windowMs: 3600000,
      },
      webhookSupport: true,
    });

    // Cloudflare
    this.registerConnector({
      provider: 'cloudflare',
      providerType: 'other',
      name: 'Cloudflare',
      authType: 'api_key',
      apiConfig: {
        baseUrl: 'https://api.cloudflare.com/client/v4',
        authHeader: 'Authorization',
        authPrefix: 'Bearer',
        endpoints: {
          listZones: {
            method: 'GET',
            path: '/zones',
            description: 'List zones',
            requiresAuth: true,
            rateLimited: true,
          },
          listDNSRecords: {
            method: 'GET',
            path: '/zones/{zone_identifier}/dns_records',
            description: 'List DNS records',
            requiresAuth: true,
            rateLimited: true,
          },
          createDNSRecord: {
            method: 'POST',
            path: '/zones/{zone_identifier}/dns_records',
            description: 'Create DNS record',
            requiresAuth: true,
            rateLimited: true,
          },
          listWorkers: {
            method: 'GET',
            path: '/accounts/{account_identifier}/workers/scripts',
            description: 'List Workers',
            requiresAuth: true,
            rateLimited: true,
          },
        },
      },
      scopes: [],
      capabilities: {
        read: ['zones', 'dns', 'workers', 'pages', 'analytics', 'ssl'],
        write: ['dns', 'workers', 'pages', 'ssl'],
        webhooks: [],
        realtime: false,
      },
      rateLimits: {
        requestsPerWindow: 1200,
        windowMs: 300000, // 5 minutes
      },
      webhookSupport: false,
    });
  }

  registerConnector(config: ConnectorConfig) {
    this.connectors.set(config.provider, config);
  }

  getConnector(provider: string): ConnectorConfig | undefined {
    return this.connectors.get(provider);
  }

  getAllConnectors(): ConnectorConfig[] {
    return Array.from(this.connectors.values());
  }

  getConnectorsByType(type: ConnectorConfig['providerType']): ConnectorConfig[] {
    return Array.from(this.connectors.values()).filter(c => c.providerType === type);
  }

  async getConnectedAccounts(tenantId: string): Promise<ConnectedAccount[]> {
    const supabase = getSupabaseClient(this.env);

    const { data, error } = await supabase
      .from('connected_accounts')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('status', 'active')
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(`Failed to fetch connected accounts: ${error.message}`);
    }

    return data || [];
  }

  async getConnectedAccount(tenantId: string, accountId: string): Promise<ConnectedAccount | null> {
    const supabase = getSupabaseClient(this.env);

    const { data, error } = await supabase
      .from('connected_accounts')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('id', accountId)
      .single();

    if (error) {
      if (error.code === 'PGRST116') return null;
      throw new Error(`Failed to fetch connected account: ${error.message}`);
    }

    return data;
  }

  async connectAccount(
    tenantId: string,
    integrationId: string,
    provider: string,
    accountData: ConnectAccountInput
  ): Promise<ConnectedAccount> {
    const supabase = getSupabaseClient(this.env);
    const connector = this.getConnector(provider);

    if (!connector) {
      throw new Error(`Unknown provider: ${provider}`);
    }

    // Encrypt sensitive tokens
    const encryptedAccessToken = this.encryptToken(accountData.accessToken || '');
    const encryptedRefreshToken = accountData.refreshToken
      ? this.encryptToken(accountData.refreshToken)
      : null;

    const { data, error } = await supabase
      .from('connected_accounts')
      .insert({
        tenant_id: tenantId,
        integration_id: integrationId,
        provider,
        account_id: accountData.accountId,
        account_name: accountData.accountName,
        account_email: accountData.accountEmail,
        access_token: encryptedAccessToken,
        refresh_token: encryptedRefreshToken,
        expires_at: accountData.expiresAt,
        scopes: accountData.scopes || connector.scopes,
        metadata: accountData.metadata || {},
        status: 'active',
        last_sync_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) {
      throw new Error(`Failed to connect account: ${error.message}`);
    }

    // Update integration status
    await supabase
      .from('integrations')
      .update({ status: 'connected', last_sync_at: new Date().toISOString() })
      .eq('id', integrationId);

    return {
      ...data,
      access_token: accountData.accessToken || '',
      refresh_token: accountData.refreshToken,
    };
  }

  async disconnectAccount(tenantId: string, accountId: string): Promise<void> {
    const supabase = getSupabaseClient(this.env);

    const { error } = await supabase
      .from('connected_accounts')
      .update({ status: 'revoked' })
      .eq('tenant_id', tenantId)
      .eq('id', accountId);

    if (error) {
      throw new Error(`Failed to disconnect account: ${error.message}`);
    }
  }

  async refreshAccessToken(tenantId: string, accountId: string): Promise<string> {
    const supabase = getSupabaseClient(this.env);
    const account = await this.getConnectedAccount(tenantId, accountId);

    if (!account || !account.refresh_token) {
      throw new Error('No refresh token available');
    }

    const connector = this.getConnector(account.provider);
    if (!connector?.oauthConfig) {
      throw new Error('Provider does not support token refresh');
    }

    const refreshToken = this.decryptToken(account.refresh_token);

    const tokenResponse = await fetch(connector.oauthConfig.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: connector.oauthConfig.clientId,
        client_secret: connector.oauthConfig.clientSecret,
      }),
    });

    if (!tokenResponse.ok) {
      const error = await tokenResponse.json() as { error?: string; error_description?: string };
      throw new Error(`Token refresh failed: ${error.error_description || error.error}`);
    }

    const tokens = await tokenResponse.json() as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };

    // Update stored tokens
    await supabase
      .from('connected_accounts')
      .update({
        access_token: this.encryptToken(tokens.access_token),
        refresh_token: tokens.refresh_token ? this.encryptToken(tokens.refresh_token) : account.refresh_token,
        expires_at: tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000).toISOString() : account.expires_at,
        last_sync_at: new Date().toISOString(),
      })
      .eq('id', accountId);

    return tokens.access_token;
  }

  async makeAuthenticatedRequest<T = Record<string, any>>(
    tenantId: string,
    accountId: string,
    endpoint: string,
    options: RequestInit = {}
  ): Promise<T> {
    const account = await this.getConnectedAccount(tenantId, accountId);

    if (!account) {
      throw new Error('Connected account not found');
    }

    const connector = this.getConnector(account.provider);
    if (!connector) {
      throw new Error(`Unknown provider: ${account.provider}`);
    }

    let accessToken = this.decryptToken(account.access_token);

    // Check if token is expired
    if (account.expires_at && new Date(account.expires_at) < new Date()) {
      if (account.refresh_token && connector.oauthConfig) {
        accessToken = await this.refreshAccessToken(tenantId, accountId);
      } else {
        throw new Error('Access token expired and no refresh token available');
      }
    }

    const baseUrl = connector.apiConfig?.baseUrl || '';
    const url = `${baseUrl}${endpoint}`;

    const authHeader = connector.apiConfig?.authHeader || 'Authorization';
    const authPrefix = connector.apiConfig?.authPrefix || 'Bearer';

    const response = await fetch(url, {
      ...options,
      headers: {
        ...options.headers,
        [authHeader]: `${authPrefix} ${accessToken}`,
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({})) as { error?: { message?: string } };
      throw new Error(`API request failed: ${response.status} ${error.error?.message || response.statusText}`);
    }

    return response.json();
  }

  private encryptToken(token: string): string {
    // In production, use proper encryption (e.g., AES-256-GCM with Supabase Vault or Cloudflare Workers KV encryption)
    // For now, using base64 as placeholder
    return encodeBase64(token);
  }

  private decryptToken(encryptedToken: string): string {
    return decodeBase64(encryptedToken);
  }

  // OAuth URL generation
  generateOAuthUrl(provider: string, tenantId: string, integrationId?: string): string {
    const connector = this.getConnector(provider);
    if (!connector?.oauthConfig) {
      throw new Error(`Provider ${provider} does not support OAuth`);
    }

    const state = encodeBase64(JSON.stringify({ tenantId, integrationId }));
    const params = new URLSearchParams({
      client_id: connector.oauthConfig.clientId,
      redirect_uri: connector.oauthConfig.redirectUri,
      scope: connector.oauthConfig.scopes.join(' '),
      response_type: 'code',
      state,
    });

    if (connector.oauthConfig.pkce) {
      // PKCE implementation would go here
      params.append('code_challenge_method', 'S256');
      // code_challenge would be generated from code_verifier
    }

    return `${connector.oauthConfig.authorizationUrl}?${params.toString()}`;
  }

  // OAuth callback handling
  async handleOAuthCallback(
    provider: string,
    code: string,
    state: string
  ): Promise<{ accessToken: string; refreshToken?: string; expiresAt?: string; accountId: string; accountName: string; accountEmail?: string; scopes: string[] }> {
    const connector = this.getConnector(provider);
    if (!connector?.oauthConfig) {
      throw new Error(`Provider ${provider} does not support OAuth`);
    }

    const { tenantId, integrationId } = JSON.parse(decodeBase64(state));

    const tokenResponse = await fetch(connector.oauthConfig.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: connector.oauthConfig.redirectUri,
        client_id: connector.oauthConfig.clientId,
        client_secret: connector.oauthConfig.clientSecret,
      }),
    });

    if (!tokenResponse.ok) {
      const error = await tokenResponse.json() as { error?: string; error_description?: string };
      throw new Error(`Token exchange failed: ${error.error_description || error.error}`);
    }

    const tokens = await tokenResponse.json() as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };

    // Fetch account info (provider-specific)
    const accountInfo = await this.fetchAccountInfo(provider, tokens.access_token, connector);

    return {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt: tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000).toISOString() : undefined,
      accountId: accountInfo.id,
      accountName: accountInfo.name,
      accountEmail: accountInfo.email,
      scopes: tokens.scope?.split(' ') || connector.oauthConfig.scopes,
    };
  }

  private async fetchAccountInfo(
    provider: string,
    accessToken: string,
    connector: ConnectorConfig
  ): Promise<{ id: string; name: string; email?: string }> {
    // Provider-specific account info fetching
    switch (provider) {
      case 'facebook':
        return this.fetchFacebookAccount(accessToken);
      case 'instagram':
        return this.fetchInstagramAccount(accessToken);
      case 'linkedin':
        return this.fetchLinkedInAccount(accessToken);
      case 'twitter':
        return this.fetchTwitterAccount(accessToken);
      case 'google_analytics':
      case 'google_search_console':
      case 'google_ads':
        return this.fetchGoogleAccount(accessToken);
      case 'tiktok':
        return this.fetchTikTokAccount(accessToken);
      case 'shopify':
        return this.fetchShopifyAccount(accessToken);
      case 'wordpress':
        return this.fetchWordPressAccount(accessToken);
      default:
        return { id: 'unknown', name: 'Unknown Account' };
    }
  }

  private async fetchFacebookAccount(accessToken: string) {
    const response = await fetch(`https://graph.facebook.com/v18.0/me?fields=id,name,email&access_token=${accessToken}`);
    return (await response.json()) as { id: string; name: string; email?: string };
  }

  private async fetchInstagramAccount(accessToken: string) {
    const response = await fetch(`https://graph.instagram.com/me?fields=id,username&access_token=${accessToken}`);
    return (await response.json()) as { id: string; name: string; email?: string };
  }

  private async fetchLinkedInAccount(accessToken: string) {
    const response = await fetch('https://api.linkedin.com/v2/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    return (await response.json()) as { id: string; name: string; email?: string };
  }

  private async fetchTwitterAccount(accessToken: string) {
    const response = await fetch('https://api.twitter.com/2/users/me', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    return (await response.json()) as { id: string; name: string; email?: string };
  }

  private async fetchGoogleAccount(accessToken: string) {
    const response = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    return (await response.json()) as { id: string; name: string; email?: string };
  }

  private async fetchTikTokAccount(accessToken: string) {
    const response = await fetch('https://open.tiktokapis.com/v2/user/info/', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    return (await response.json()) as { id: string; name: string; email?: string };
  }

  private async fetchShopifyAccount(accessToken: string) {
    // Requires shop domain - would be stored in metadata
    return { id: 'shopify', name: 'Shopify Store' };
  }

  private async fetchWordPressAccount(accessToken: string) {
    const response = await fetch('https://public-api.wordpress.com/rest/v1.1/me/', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    return (await response.json()) as { id: string; name: string; email?: string };
  }
}