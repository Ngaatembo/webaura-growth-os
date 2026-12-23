import type { Env } from '../lib/types';
import { ConnectorRegistry, ConnectedAccount } from './connector-registry';
import { getSupabaseClient } from '../lib/supabase';

export interface PublishResult {
  success: boolean;
  postId?: string;
  url?: string;
  error?: string;
}

export interface AnalyticsResult {
  success: boolean;
  data?: Record<string, any>;
  error?: string;
}

export interface SyncResult {
  success: boolean;
  recordsSynced: number;
  error?: string;
}

export class IntegrationService {
  private connectorRegistry: ConnectorRegistry;
  private env: Env;

  constructor(env: Env) {
    this.env = env;
    this.connectorRegistry = new ConnectorRegistry(env);
  }

  // =============================================
  // SOCIAL MEDIA PUBLISHING
  // =============================================

  async publishToFacebook(
    tenantId: string,
    accountId: string,
    content: { message: string; link?: string; imageUrl?: string; videoUrl?: string }
  ): Promise<PublishResult> {
    try {
      const account = await this.connectorRegistry.getConnectedAccount(tenantId, accountId);
      if (!account) throw new Error('Account not found');

      // Facebook Graph API - publish to page feed
      const pageId = account.metadata.page_id || account.account_id;
      const endpoint = `/${pageId}/feed`;

      const body: Record<string, any> = { message: content.message };
      if (content.link) body.link = content.link;

      const result = await this.connectorRegistry.makeAuthenticatedRequest(
        tenantId,
        accountId,
        endpoint,
        { method: 'POST', body: JSON.stringify(body) }
      );

      return {
        success: true,
        postId: result.id,
        url: `https://facebook.com/${result.id.replace('_', '/posts/')}`,
      };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async publishToInstagram(
    tenantId: string,
    accountId: string,
    content: { caption: string; imageUrl: string; isCarousel?: boolean; carouselUrls?: string[] }
  ): Promise<PublishResult> {
    try {
      const account = await this.connectorRegistry.getConnectedAccount(tenantId, accountId);
      if (!account) throw new Error('Account not found');

      // Instagram requires two-step process: create media container, then publish
      const igUserId = account.metadata.ig_user_id || account.account_id;

      // Step 1: Create media container
      const containerEndpoint = `/${igUserId}/media`;
      const containerBody: Record<string, any> = {
        image_url: content.imageUrl,
        caption: content.caption,
      };

      if (content.isCarousel && content.carouselUrls) {
        containerBody.media_type = 'CAROUSEL';
        containerBody.children = content.carouselUrls;
      }

      const container = await this.connectorRegistry.makeAuthenticatedRequest(
        tenantId,
        accountId,
        containerEndpoint,
        { method: 'POST', body: JSON.stringify(containerBody) }
      );

      // Step 2: Publish the container
      const publishEndpoint = `/${igUserId}/media_publish`;
      const publishBody = { creation_id: container.id };

      const result = await this.connectorRegistry.makeAuthenticatedRequest(
        tenantId,
        accountId,
        publishEndpoint,
        { method: 'POST', body: JSON.stringify(publishBody) }
      );

      return {
        success: true,
        postId: result.id,
        url: `https://instagram.com/p/${result.id}`,
      };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async publishToLinkedIn(
    tenantId: string,
    accountId: string,
    content: { text: string; articleUrl?: string; imageUrl?: string }
  ): Promise<PublishResult> {
    try {
      const account = await this.connectorRegistry.getConnectedAccount(tenantId, accountId);
      if (!account) throw new Error('Account not found');

      // LinkedIn UGC Posts API
      const endpoint = '/ugcPosts';
      const authorUrn = account.metadata.author_urn || `urn:li:person:${account.account_id}`;

      const body: Record<string, any> = {
        author: authorUrn,
        lifecycleState: 'PUBLISHED',
        specificContent: {
          'com.linkedin.ugc.ShareContent': {
            shareCommentary: { text: content.text },
            shareMediaCategory: 'NONE',
          },
        },
        visibility: { 'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC' },
      };

      if (content.articleUrl) {
        body.specificContent['com.linkedin.ugc.ShareContent'].shareMediaCategory = 'ARTICLE';
        body.specificContent['com.linkedin.ugc.ShareContent'].media = [{
          status: 'READY',
          description: { text: content.text },
          originalUrl: content.articleUrl,
        }];
      } else if (content.imageUrl) {
        // Would need to upload image first
        body.specificContent['com.linkedin.ugc.ShareContent'].shareMediaCategory = 'IMAGE';
      }

      const result = await this.connectorRegistry.makeAuthenticatedRequest(
        tenantId,
        accountId,
        endpoint,
        { method: 'POST', body: JSON.stringify(body) }
      );

      return {
        success: true,
        postId: result.id,
        url: `https://linkedin.com/feed/update/${result.id}`,
      };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async publishToTwitter(
    tenantId: string,
    accountId: string,
    content: { text: string; mediaIds?: string[]; replyTo?: string }
  ): Promise<PublishResult> {
    try {
      const account = await this.connectorRegistry.getConnectedAccount(tenantId, accountId);
      if (!account) throw new Error('Account not found');

      const endpoint = '/2/tweets';
      const body: Record<string, any> = { text: content.text };

      if (content.mediaIds && content.mediaIds.length > 0) {
        body.media = { media_ids: content.mediaIds };
      }

      if (content.replyTo) {
        body.reply = { in_reply_to_tweet_id: content.replyTo };
      }

      const result = await this.connectorRegistry.makeAuthenticatedRequest(
        tenantId,
        accountId,
        endpoint,
        { method: 'POST', body: JSON.stringify(body) }
      );

      return {
        success: true,
        postId: result.data.id,
        url: `https://twitter.com/user/status/${result.data.id}`,
      };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async publishToTikTok(
    tenantId: string,
    accountId: string,
    content: { videoUrl: string; caption: string; privacyLevel?: 'PUBLIC' | 'FRIENDS' | 'PRIVATE' }
  ): Promise<PublishResult> {
    try {
      const account = await this.connectorRegistry.getConnectedAccount(tenantId, accountId);
      if (!account) throw new Error('Account not found');

      // TikTok Content Posting API
      const endpoint = '/v2/video/upload/';

      // This is a simplified version - real implementation requires video upload
      const body = {
        video_url: content.videoUrl,
        caption: content.caption,
        privacy_level: content.privacyLevel || 'PUBLIC',
      };

      const result = await this.connectorRegistry.makeAuthenticatedRequest(
        tenantId,
        accountId,
        endpoint,
        { method: 'POST', body: JSON.stringify(body) }
      );

      return {
        success: true,
        postId: result.data?.video_id,
        url: `https://tiktok.com/@${account.account_name}/video/${result.data?.video_id}`,
      };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  // Generic publish method that routes to platform-specific methods
  async publishContent(
    tenantId: string,
    accountId: string,
    platform: string,
    content: Record<string, any>
  ): Promise<PublishResult> {
    switch (platform.toLowerCase()) {
      case 'facebook':
        return this.publishToFacebook(tenantId, accountId, content as { message: string; link?: string; imageUrl?: string; videoUrl?: string });
      case 'instagram':
        return this.publishToInstagram(tenantId, accountId, content as { caption: string; imageUrl: string; isCarousel?: boolean; carouselUrls?: string[] });
      case 'linkedin':
        return this.publishToLinkedIn(tenantId, accountId, content as { text: string; articleUrl?: string; imageUrl?: string });
      case 'twitter':
      case 'x':
        return this.publishToTwitter(tenantId, accountId, content as { text: string; mediaIds?: string[]; replyTo?: string });
      case 'tiktok':
        return this.publishToTikTok(tenantId, accountId, content as { videoUrl: string; caption: string; privacyLevel?: 'PUBLIC' | 'FRIENDS' | 'PRIVATE' });
      default:
        return { success: false, error: `Unsupported platform: ${platform}` };
    }
  }

  // =============================================
  // ANALYTICS FETCHING
  // =============================================

  async fetchFacebookInsights(
    tenantId: string,
    accountId: string,
    metrics: string[],
    since?: string,
    until?: string
  ): Promise<AnalyticsResult> {
    try {
      const account = await this.connectorRegistry.getConnectedAccount(tenantId, accountId);
      if (!account) throw new Error('Account not found');

      const pageId = account.metadata.page_id || account.account_id;
      const metricsParam = metrics.join(',');
      let endpoint = `/${pageId}/insights?metric=${metricsParam}`;

      if (since) endpoint += `&since=${since}`;
      if (until) endpoint += `&until=${until}`;

      const result = await this.connectorRegistry.makeAuthenticatedRequest(
        tenantId,
        accountId,
        endpoint
      );

      return { success: true, data: result.data };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async fetchInstagramInsights(
    tenantId: string,
    accountId: string,
    metrics: string[],
    period: 'day' | 'week' | 'days_28' = 'day'
  ): Promise<AnalyticsResult> {
    try {
      const account = await this.connectorRegistry.getConnectedAccount(tenantId, accountId);
      if (!account) throw new Error('Account not found');

      const igUserId = account.metadata.ig_user_id || account.account_id;
      const metricsParam = metrics.join(',');
      const endpoint = `/${igUserId}/insights?metric=${metricsParam}&period=${period}`;

      const result = await this.connectorRegistry.makeAuthenticatedRequest(
        tenantId,
        accountId,
        endpoint
      );

      return { success: true, data: result.data };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async fetchLinkedInAnalytics(
    tenantId: string,
    accountId: string,
    postUrn: string
  ): Promise<AnalyticsResult> {
    try {
      const account = await this.connectorRegistry.getConnectedAccount(tenantId, accountId);
      if (!account) throw new Error('Account not found');

      const endpoint = `/socialActions/${postUrn}`;
      const result = await this.connectorRegistry.makeAuthenticatedRequest(
        tenantId,
        accountId,
        endpoint
      );

      return { success: true, data: result };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async fetchTwitterAnalytics(
    tenantId: string,
    accountId: string,
    tweetIds: string[]
  ): Promise<AnalyticsResult> {
    try {
      const account = await this.connectorRegistry.getConnectedAccount(tenantId, accountId);
      if (!account) throw new Error('Account not found');

      const tweetIdsParam = tweetIds.join(',');
      const endpoint = `/2/tweets?ids=${tweetIdsParam}&tweet.fields=public_metrics,created_at`;

      const result = await this.connectorRegistry.makeAuthenticatedRequest(
        tenantId,
        accountId,
        endpoint
      );

      return { success: true, data: result.data };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async fetchGoogleAnalytics(
    tenantId: string,
    accountId: string,
    propertyId: string,
    dimensions: string[],
    metrics: string[],
    dateRange: { startDate: string; endDate: string }
  ): Promise<AnalyticsResult> {
    try {
      const account = await this.connectorRegistry.getConnectedAccount(tenantId, accountId);
      if (!account) throw new Error('Account not found');

      // Google Analytics Data API v1
      const endpoint = `/v1beta/properties/${propertyId}:runReport`;
      const body = {
        dimensions: dimensions.map(name => ({ name })),
        metrics: metrics.map(name => ({ name })),
        dateRanges: [{
          startDate: dateRange.startDate,
          endDate: dateRange.endDate,
        }],
      };

      const result = await this.connectorRegistry.makeAuthenticatedRequest(
        tenantId,
        accountId,
        endpoint,
        { method: 'POST', body: JSON.stringify(body) }
      );

      return { success: true, data: result };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async fetchGoogleSearchConsole(
    tenantId: string,
    accountId: string,
    siteUrl: string,
    dimensions: string[],
    dateRange: { startDate: string; endDate: string }
  ): Promise<AnalyticsResult> {
    try {
      const account = await this.connectorRegistry.getConnectedAccount(tenantId, accountId);
      if (!account) throw new Error('Account not found');

      // Search Console API
      const endpoint = `/v1/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
      const body = {
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        dimensions,
        rowLimit: 1000,
      };

      const result = await this.connectorRegistry.makeAuthenticatedRequest(
        tenantId,
        accountId,
        endpoint,
        { method: 'POST', body: JSON.stringify(body) }
      );

      return { success: true, data: result.rows };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  // =============================================
  // ADVERTISING MANAGEMENT
  // =============================================

  async fetchMetaAdAccounts(tenantId: string, accountId: string): Promise<AnalyticsResult> {
    try {
      const account = await this.connectorRegistry.getConnectedAccount(tenantId, accountId);
      if (!account) throw new Error('Account not found');

      // Get ad accounts for the business
      const businessId = account.metadata.business_id;
      if (!businessId) throw new Error('Business ID not found in account metadata');

      const endpoint = `/${businessId}/owned_ad_accounts?fields=id,name,account_status,currency,timezone_name`;
      const result = await this.connectorRegistry.makeAuthenticatedRequest(
        tenantId,
        accountId,
        endpoint
      );

      return { success: true, data: result.data };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async fetchMetaCampaigns(
    tenantId: string,
    accountId: string,
    adAccountId: string,
    fields: string[] = ['id', 'name', 'objective', 'status', 'daily_budget', 'lifetime_budget']
  ): Promise<AnalyticsResult> {
    try {
      const account = await this.connectorRegistry.getConnectedAccount(tenantId, accountId);
      if (!account) throw new Error('Account not found');

      const fieldsParam = fields.join(',');
      const endpoint = `/act_${adAccountId}/campaigns?fields=${fieldsParam}`;

      const result = await this.connectorRegistry.makeAuthenticatedRequest(
        tenantId,
        accountId,
        endpoint
      );

      return { success: true, data: result.data };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async fetchMetaCampaignInsights(
    tenantId: string,
    accountId: string,
    adAccountId: string,
    campaignIds: string[],
    metrics: string[] = [
      'impressions', 'clicks', 'spend', 'ctr', 'cpc', 'cpp',
      'actions', 'action_values', 'cost_per_action_type'
    ],
    datePreset: string = 'last_30d'
  ): Promise<AnalyticsResult> {
    try {
      const account = await this.connectorRegistry.getConnectedAccount(tenantId, accountId);
      if (!account) throw new Error('Account not found');

      const metricsParam = metrics.join(',');
      const campaignFilter = campaignIds.map(id => `'${id}'`).join(',');
      const endpoint = `/act_${adAccountId}/insights?level=campaign&fields=${metricsParam}&date_preset=${datePreset}&filtering=[{field:"campaign.id",operator:"IN",value:[${campaignFilter}]}]`;

      const result = await this.connectorRegistry.makeAuthenticatedRequest(
        tenantId,
        accountId,
        endpoint
      );

      return { success: true, data: result.data };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async createMetaCampaign(
    tenantId: string,
    accountId: string,
    adAccountId: string,
    campaign: {
      name: string;
      objective: string;
      status: 'PAUSED' | 'ACTIVE';
      dailyBudget?: number;
      lifetimeBudget?: number;
      startTime?: string;
      stopTime?: string;
    }
  ): Promise<PublishResult> {
    try {
      const account = await this.connectorRegistry.getConnectedAccount(tenantId, accountId);
      if (!account) throw new Error('Account not found');

      const endpoint = `/act_${adAccountId}/campaigns`;
      const body: Record<string, any> = {
        name: campaign.name,
        objective: campaign.objective,
        status: campaign.status,
      };

      if (campaign.dailyBudget) body.daily_budget = Math.round(campaign.dailyBudget * 100); // Convert to cents
      if (campaign.lifetimeBudget) body.lifetime_budget = Math.round(campaign.lifetimeBudget * 100);
      if (campaign.startTime) body.start_time = campaign.startTime;
      if (campaign.stopTime) body.stop_time = campaign.stopTime;

      const result = await this.connectorRegistry.makeAuthenticatedRequest(
        tenantId,
        accountId,
        endpoint,
        { method: 'POST', body: JSON.stringify(body) }
      );

      return {
        success: true,
        postId: result.id,
      };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async createMetaAdSet(
    tenantId: string,
    accountId: string,
    adAccountId: string,
    adSet: {
      name: string;
      campaignId: string;
      dailyBudget?: number;
      lifetimeBudget?: number;
      bidAmount?: number;
      billingEvent: 'IMPRESSIONS' | 'LINK_CLICKS' | 'POST_ENGAGEMENT';
      optimizationGoal: string;
      targeting: Record<string, any>;
      startTime?: string;
      endTime?: string;
      status: 'PAUSED' | 'ACTIVE';
    }
  ): Promise<PublishResult> {
    try {
      const account = await this.connectorRegistry.getConnectedAccount(tenantId, accountId);
      if (!account) throw new Error('Account not found');

      const endpoint = `/act_${adAccountId}/adsets`;
      const body: Record<string, any> = {
        name: adSet.name,
        campaign_id: adSet.campaignId,
        billing_event: adSet.billingEvent,
        optimization_goal: adSet.optimizationGoal,
        targeting: adSet.targeting,
        status: adSet.status,
      };

      if (adSet.dailyBudget) body.daily_budget = Math.round(adSet.dailyBudget * 100);
      if (adSet.lifetimeBudget) body.lifetime_budget = Math.round(adSet.lifetimeBudget * 100);
      if (adSet.bidAmount) body.bid_amount = Math.round(adSet.bidAmount * 100);
      if (adSet.startTime) body.start_time = adSet.startTime;
      if (adSet.endTime) body.end_time = adSet.endTime;

      const result = await this.connectorRegistry.makeAuthenticatedRequest(
        tenantId,
        accountId,
        endpoint,
        { method: 'POST', body: JSON.stringify(body) }
      );

      return { success: true, postId: result.id };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  // =============================================
  // DATA SYNCHRONIZATION
  // =============================================

  async syncFacebookData(tenantId: string, accountId: string): Promise<SyncResult> {
    try {
      const account = await this.connectorRegistry.getConnectedAccount(tenantId, accountId);
      if (!account) throw new Error('Account not found');

      const supabase = getSupabaseClient(this.env);
      let recordsSynced = 0;

      // Sync page info
      const pageId = account.metadata.page_id || account.account_id;
      const pageEndpoint = `/${pageId}?fields=id,name,category,fan_count,link,picture{url}`;
      const pageData = await this.connectorRegistry.makeAuthenticatedRequest(tenantId, accountId, pageEndpoint);

      await supabase
        .from('connected_accounts')
        .update({
          metadata: { ...account.metadata, ...pageData, last_synced_at: new Date().toISOString() },
          last_sync_at: new Date().toISOString(),
        })
        .eq('id', accountId);
      recordsSynced++;

      // Sync recent posts
      const postsEndpoint = `/${pageId}/posts?fields=id,message,created_time,permalink_url,insights.metric(post_impressions,post_engaged_users,post_clicks)&limit=50`;
      const postsData = await this.connectorRegistry.makeAuthenticatedRequest(tenantId, accountId, postsEndpoint);

      for (const post of postsData.data || []) {
        // Store or update post in content_items or analytics table
        await supabase
          .from('content_items')
          .upsert({
            tenant_id: tenantId,
            title: post.message?.slice(0, 255) || 'Facebook Post',
            content: post.message,
            content_type: 'post',
            platform: 'facebook',
            status: 'published',
            published_at: post.created_time,
            engagement: post.insights?.data?.reduce((acc: any, m: any) => {
              acc[m.name] = m.values?.[0]?.value || 0;
              return acc;
            }, {}) || {},
            metadata: { external_id: post.id, url: post.permalink_url },
          }, { onConflict: 'tenant_id,metadata->>external_id' });
        recordsSynced++;
      }

      return { success: true, recordsSynced };
    } catch (error) {
      return { success: false, recordsSynced: 0, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async syncInstagramData(tenantId: string, accountId: string): Promise<SyncResult> {
    try {
      const account = await this.connectorRegistry.getConnectedAccount(tenantId, accountId);
      if (!account) throw new Error('Account not found');

      const supabase = getSupabaseClient(this.env);
      let recordsSynced = 0;

      // Sync recent media
      const igUserId = account.metadata.ig_user_id || account.account_id;
      const mediaEndpoint = `/${igUserId}/media?fields=id,caption,media_type,media_url,permalink,timestamp,like_count,comments_count&limit=50`;
      const mediaData = await this.connectorRegistry.makeAuthenticatedRequest(tenantId, accountId, mediaEndpoint);

      for (const media of mediaData.data || []) {
        await supabase
          .from('content_items')
          .upsert({
            tenant_id: tenantId,
            title: media.caption?.slice(0, 255) || 'Instagram Post',
            content: media.caption,
            content_type: media.media_type === 'VIDEO' ? 'video' : 'image',
            platform: 'instagram',
            status: 'published',
            published_at: media.timestamp,
            engagement: { likes: media.like_count, comments: media.comments_count },
            metadata: { external_id: media.id, url: media.permalink },
          }, { onConflict: 'tenant_id,metadata->>external_id' });
        recordsSynced++;
      }

      await supabase
        .from('connected_accounts')
        .update({ last_sync_at: new Date().toISOString() })
        .eq('id', accountId);

      return { success: true, recordsSynced };
    } catch (error) {
      return { success: false, recordsSynced: 0, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  async syncGoogleAnalytics(tenantId: string, accountId: string, propertyId: string): Promise<SyncResult> {
    try {
      const supabase = getSupabaseClient(this.env);
      let recordsSynced = 0;

      // Fetch last 30 days of key metrics
      const endDate = new Date().toISOString().split('T')[0];
      const startDate = new Date(Date.now() - 30 * 86400000).toISOString().split('T')[0];

      const result = await this.fetchGoogleAnalytics(tenantId, accountId, propertyId, ['date', 'sessionDefaultChannelGroup'], ['sessions', 'totalUsers', 'screenPageViews', 'averageSessionDuration'], { startDate, endDate });

      if (result.success && result.data?.rows) {
        for (const row of result.data.rows) {
          await supabase
            .from('analytics_snapshots')
            .upsert({
              tenant_id: tenantId,
              source: 'google_analytics',
              date: row.dimensionValues[0].value,
              channel: row.dimensionValues[1]?.value,
              metrics: {
                sessions: parseInt(row.metricValues[0].value),
                users: parseInt(row.metricValues[1].value),
                pageviews: parseInt(row.metricValues[2].value),
                avg_session_duration: parseFloat(row.metricValues[3].value),
              },
            }, { onConflict: 'tenant_id,source,date,channel' });
          recordsSynced++;
        }
      }

      return { success: true, recordsSynced };
    } catch (error) {
      return { success: false, recordsSynced: 0, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  }

  // =============================================
  // WEBHOOK HANDLING
  // =============================================

  async handleFacebookWebhook(tenantId: string, payload: any): Promise<void> {
    const supabase = getSupabaseClient(this.env);

    // Process webhook entries
    for (const entry of payload.entry || []) {
      for (const change of entry.changes || []) {
        const { field, value } = change;

        switch (field) {
          case 'feed':
            // New post on page
            await this.processFacebookPost(tenantId, value);
            break;
          case 'messages':
            // New message
            await this.processFacebookMessage(tenantId, value);
            break;
          case 'leadgen':
            // New lead
            await this.processFacebookLead(tenantId, value);
            break;
        }
      }
    }
  }

  async handleInstagramWebhook(tenantId: string, payload: any): Promise<void> {
    const supabase = getSupabaseClient(this.env);

    for (const entry of payload.entry || []) {
      for (const change of entry.changes || []) {
        const { field, value } = change;

        if (field === 'comments') {
          // New comment on media
          await this.processInstagramComment(tenantId, value);
        }
      }
    }
  }

  async handleMetaAdsWebhook(tenantId: string, payload: any): Promise<void> {
    const supabase = getSupabaseClient(this.env);

    for (const entry of payload.entry || []) {
      for (const change of entry.changes || []) {
        const { field, value } = change;

        if (field === 'leadgen') {
          // New lead from lead form
          await this.processMetaLead(tenantId, value);
        }
      }
    }
  }

  private async processFacebookPost(tenantId: string, value: any): Promise<void> {
    const supabase = getSupabaseClient(this.env);

    if (value.item === 'post' && value.verb === 'add') {
      // New post published
      await supabase.from('content_items').upsert({
        tenant_id: tenantId,
        title: value.message?.slice(0, 255) || 'Facebook Post',
        content: value.message,
        content_type: 'post',
        platform: 'facebook',
        status: 'published',
        published_at: value.created_time,
        metadata: { external_id: value.post_id, webhook: true },
      }, { onConflict: 'tenant_id,metadata->>external_id' });
    }
  }

  private async processFacebookMessage(tenantId: string, value: any): Promise<void> {
    const supabase = getSupabaseClient(this.env);

    // Create or find conversation
    const { data: conversation } = await supabase
      .from('conversations')
      .upsert({
        tenant_id: tenantId,
        channel: 'facebook_messenger',
        subject: `Message from ${value.sender?.name || 'Unknown'}`,
        status: 'open',
        metadata: { external_thread_id: value.thread_id },
      }, { onConflict: 'tenant_id,metadata->>external_thread_id' })
      .select()
      .single();

    if (conversation) {
      // Add message
      await supabase.from('messages').insert({
        tenant_id: tenantId,
        conversation_id: conversation.id,
        type: 'inbound',
        direction: 'incoming',
        content: value.message?.text || '',
        metadata: { external_id: value.message?.mid, sender: value.sender },
      });

      // Update conversation timestamp
      await supabase
        .from('conversations')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', conversation.id);
    }
  }

  private async processFacebookLead(tenantId: string, value: any): Promise<void> {
    const supabase = getSupabaseClient(this.env);

    const fieldData = value.field_data || [];
    const leadData: Record<string, any> = {};
    for (const field of fieldData) {
      leadData[field.name] = field.values?.[0];
    }

    // Create prospect
    await supabase.from('prospects').insert({
      tenant_id: tenantId,
      name: `${leadData.first_name || ''} ${leadData.last_name || ''}`.trim() || 'Facebook Lead',
      company: leadData.company_name,
      email: leadData.email,
      phone: leadData.phone_number,
      source: 'facebook_lead_ad',
      status: 'new',
      lead_score: 50,
      metadata: { lead_id: value.leadgen_id, form_id: value.form_id, field_data: leadData },
    });
  }

  private async processInstagramComment(tenantId: string, value: any): Promise<void> {
    const supabase = getSupabaseClient(this.env);

    // Find related content item
    const { data: contentItem } = await supabase
      .from('content_items')
      .select('id, engagement')
      .eq('tenant_id', tenantId)
      .eq('metadata->>external_id', value.media_id)
      .single();

    if (contentItem) {
      // Update engagement
      await supabase
        .from('content_items')
        .update({
          engagement: {
            ...contentItem.engagement,
            comments: (contentItem.engagement?.comments || 0) + 1,
          },
        })
        .eq('id', contentItem.id);
    }
  }

  private async processMetaLead(tenantId: string, value: any): Promise<void> {
    // Similar to Facebook lead but from ad campaigns
    await this.processFacebookLead(tenantId, value);
  }
}