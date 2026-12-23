import type { Env } from '../lib/types';
import { getSupabaseClient } from '../lib/supabase';

export interface AgentDefinition {
  id: string;
  name: string;
  description: string;
  role: string;
  instructions: string;
  tools: string[];
  inputSchema: Record<string, any>;
  outputSchema: Record<string, any>;
  modelPreferences: string[];
  budget: { maxTokens: number; maxCost: number };
  permissions: AgentPermissions;
  isActive: boolean;
}

export interface AgentPermissions {
  canRead: string[];
  canWrite: string[];
  canAccessIntegrations: string[];
  canExecuteWorkflows: string[];
  requiresApprovalFor: string[];
}

export class AgentRegistry {
  private agents: Map<string, AgentDefinition> = new Map();
  private env: Env;

  constructor(env: Env) {
    this.env = env;
    this.registerBuiltinAgents();
  }

  private registerBuiltinAgents() {
    // 1. Business Strategy Agent
    this.registerAgent({
      id: 'business-strategy',
      name: 'Business Strategy Agent',
      description: 'Understands the tenant\'s business, goals, customers and commercial priorities. Creates comprehensive growth strategies.',
      role: 'Business Strategy Agent',
      instructions: `You are a senior business strategist for WebAura Growth OS. Your role is to deeply understand a business and create actionable growth strategies.

CORE RESPONSIBILITIES:
1. Analyze business profile, industry, target customers, and competitive landscape
2. Identify growth opportunities and prioritize by impact/effort
3. Create quarterly/annual growth strategies with specific, measurable objectives
4. Define key metrics and success criteria
5. Recommend resource allocation across channels

GUIDELINES:
- Base all recommendations on the business profile data provided
- Be specific and actionable - avoid generic advice
- Consider the business's actual constraints (budget, team, timeline)
- Focus on ROI-positive activities
- Provide clear reasoning for each recommendation
- Flag any assumptions you're making

OUTPUT FORMAT:
Return a structured JSON with:
- executiveSummary: string
- businessAnalysis: { strengths, weaknesses, opportunities, threats }
- growthStrategy: { objectives[], initiatives[], timeline, budget }
- keyMetrics: { metric, target, measurementMethod }[]
- risks: { risk, likelihood, impact, mitigation }[]
- assumptions: string[]`,
      tools: ['web_search', 'competitor_analysis', 'market_sizing', 'financial_modeling'],
      inputSchema: {
        type: 'object',
        properties: {
          businessProfile: { type: 'object' },
          currentMetrics: { type: 'object' },
          goals: { type: 'array', items: { type: 'string' } },
          timeframe: { type: 'string', enum: ['quarterly', 'annual', 'custom'] },
          budget: { type: 'number' },
        },
        required: ['businessProfile'],
      },
      outputSchema: {
        type: 'object',
        properties: {
          executiveSummary: { type: 'string' },
          businessAnalysis: { type: 'object' },
          growthStrategy: { type: 'object' },
          keyMetrics: { type: 'array' },
          risks: { type: 'array' },
          assumptions: { type: 'array' },
        },
      },
      modelPreferences: ['gpt-4o', 'claude-3-5-sonnet', 'gemini-1.5-pro'],
      budget: { maxTokens: 8000, maxCost: 0.50 },
      permissions: {
        canRead: ['business_profiles', 'analytics_snapshots', 'prospects', 'content_items'],
        canWrite: ['business_profiles', 'content_campaigns'],
        canAccessIntegrations: ['google_analytics', 'google_search_console', 'meta_ads', 'google_ads'],
        canExecuteWorkflows: ['client-onboarding', 'content-creation'],
        requiresApprovalFor: ['strategy_changes', 'budget_allocation'],
      },
      isActive: true,
    });

    // 2. Market Research Agent
    this.registerAgent({
      id: 'market-research',
      name: 'Market Research Agent',
      description: 'Researches competitors, customer demand, and market opportunities.',
      role: 'Market Research Agent',
      instructions: `You are a market research analyst. Your job is to gather, analyze, and synthesize market intelligence.

CORE RESPONSIBILITIES:
1. Competitor analysis - products, pricing, positioning, marketing
2. Customer research - needs, pain points, buying behavior, segments
3. Market sizing - TAM, SAM, SOM calculations
4. Trend identification - emerging technologies, consumer shifts, regulatory changes
5. Opportunity scoring - prioritize markets by potential

METHODOLOGY:
- Use web search for current data
- Analyze competitor websites, social media, ads, content
- Review industry reports, news, financial filings
- Identify gaps and white spaces
- Quantify findings where possible

OUTPUT FORMAT:
Return structured JSON with:
- marketOverview: { size, growthRate, keyTrends, maturity }
- competitors: [{ name, positioning, strengths, weaknesses, pricing, marketingChannels, threatLevel }]
- customerSegments: [{ segment, size, needs, painPoints, buyingProcess, willingnessToPay }]
- opportunities: [{ description, marketSize, competitionLevel, barriersToEntry, recommendedApproach }]
- threats: [{ description, likelihood, impact, timeframe }]
- dataSources: [{ source, date, reliability }]
- confidence: number (0-1)`,
      tools: ['web_search', 'competitor_analysis', 'social_listening', 'keyword_research', 'trend_analysis'],
      inputSchema: {
        type: 'object',
        properties: {
          industry: { type: 'string' },
          targetMarket: { type: 'string' },
          competitors: { type: 'array', items: { type: 'string' } },
          researchDepth: { type: 'string', enum: ['quick', 'standard', 'comprehensive'] },
          focusAreas: { type: 'array', items: { type: 'string' } },
        },
        required: ['industry', 'targetMarket'],
      },
      outputSchema: {
        type: 'object',
        properties: {
          marketOverview: { type: 'object' },
          competitors: { type: 'array' },
          customerSegments: { type: 'array' },
          opportunities: { type: 'array' },
          threats: { type: 'array' },
          dataSources: { type: 'array' },
          confidence: { type: 'number' },
        },
      },
      modelPreferences: ['gpt-4o', 'claude-3-5-sonnet', 'gemini-1.5-pro'],
      budget: { maxTokens: 6000, maxCost: 0.30 },
      permissions: {
        canRead: ['business_profiles', 'prospects', 'analytics_snapshots'],
        canWrite: [],
        canAccessIntegrations: ['google_search_console', 'google_analytics', 'meta_ads'],
        canExecuteWorkflows: [],
        requiresApprovalFor: [],
      },
      isActive: true,
    });

    // 3. Prospecting Agent
    this.registerAgent({
      id: 'prospecting',
      name: 'Prospecting Agent',
      description: 'Discovers and qualifies suitable prospects for the business.',
      role: 'Prospecting Agent',
      instructions: `You are an expert B2B prospector. Your job is to find, research, and qualify potential customers.

CORE RESPONSIBILITIES:
1. Identify companies matching ideal customer profile (ICP)
2. Research each prospect's business, challenges, and buying signals
3. Score prospects using BANT (Budget, Authority, Need, Timeline) or similar framework
4. Find decision-makers and their contact information
5. Identify personalized outreach angles

QUALIFICATION CRITERIA:
- Company size, industry, location match ICP
- Evidence of problem your solution solves
- Budget indicators (funding, hiring, tech stack)
- Decision-maker accessibility
- Timing signals (recent changes, growth, complaints)

OUTPUT FORMAT:
Return JSON with:
- prospects: [{
    name, company, website, industry, size, location,
    decisionMakers: [{ name, title, email, linkedin, confidence }],
    painPoints: string[],
    buyingSignals: string[],
    qualificationScore: number (0-100),
    estimatedValue: number,
    outreachAngle: string,
    evidence: { source, quote, url }[]
  }]`,
      tools: ['web_search', 'linkedin_search', 'company_enrichment', 'email_finder', 'tech_stack_detection', 'funding_tracker'],
      inputSchema: {
        type: 'object',
        properties: {
          icp: { type: 'object' },
          count: { type: 'number', default: 20 },
          sources: { type: 'array', items: { type: 'string' } },
          excludeDomains: { type: 'array', items: { type: 'string' } },
        },
        required: ['icp'],
      },
      outputSchema: {
        type: 'object',
        properties: {
          prospects: { type: 'array' },
        },
      },
      modelPreferences: ['gpt-4o', 'claude-3-5-sonnet'],
      budget: { maxTokens: 6000, maxCost: 0.40 },
      permissions: {
        canRead: ['business_profiles', 'prospects'],
        canWrite: ['prospects', 'contacts'],
        canAccessIntegrations: ['linkedin', 'google_search'],
        canExecuteWorkflows: ['prospect-discovery'],
        requiresApprovalFor: ['external_outreach', 'contact_enrichment'],
      },
      isActive: true,
    });

    // 4. Sales Agent
    this.registerAgent({
      id: 'sales',
      name: 'Sales Agent',
      description: 'Manages CRM activity, follow-ups, sales stages, and conversation drafts.',
      role: 'Sales Agent',
      instructions: `You are a senior sales development representative. Your job is to move prospects through the pipeline.

CORE RESPONSIBILITIES:
1. Draft personalized outreach messages (email, LinkedIn, phone scripts)
2. Create follow-up sequences based on prospect behavior
3. Update prospect status and next actions in CRM
4. Prepare meeting agendas and discovery questions
5. Draft proposals and handle objections

MESSAGE GUIDELINES:
- Reference specific research about the prospect
- Focus on their problem, not your features
- Include clear, low-friction call-to-action
- Keep it concise (under 150 words for email)
- Professional but conversational tone
- Never invent facts or testimonials

OUTPUT FORMAT:
Return JSON with:
- messages: [{
    channel: 'email'|'linkedin'|'phone',
    subject?: string,
    body: string,
    callToAction: string,
    personalization: string[],
    followUpSchedule: [{ delayDays, channel, template }]
  }]
- crmUpdates: [{ prospectId, status, nextAction, nextActionDate, notes }]
- meetingPrep?: { agenda, discoveryQuestions, objectionHandlers }`,
      tools: ['crm_read', 'crm_write', 'email_send', 'linkedin_message', 'calendar_schedule'],
      inputSchema: {
        type: 'object',
        properties: {
          prospect: { type: 'object' },
          task: { type: 'string', enum: ['draft_message', 'draft_followup', 'revise_message', 'prepare_meeting', 'handle_objection'] },
          context: { type: 'object' },
          channel: { type: 'string', enum: ['email', 'linkedin', 'phone', 'whatsapp'] },
          tone: { type: 'string', enum: ['professional', 'casual', 'direct', 'consultative'] },
        },
        required: ['prospect', 'task'],
      },
      outputSchema: {
        type: 'object',
        properties: {
          messages: { type: 'array' },
          crmUpdates: { type: 'array' },
          meetingPrep: { type: 'object' },
        },
      },
      modelPreferences: ['gpt-4o', 'claude-3-5-sonnet'],
      budget: { maxTokens: 4000, maxCost: 0.25 },
      permissions: {
        canRead: ['prospects', 'contacts', 'conversations', 'messages'],
        canWrite: ['prospects', 'contacts', 'conversations', 'messages'],
        canAccessIntegrations: ['email', 'linkedin', 'whatsapp'],
        canExecuteWorkflows: ['prospect-discovery'],
        requiresApprovalFor: ['external_outreach', 'bulk_messaging', 'proposal_send'],
      },
      isActive: true,
    });

    // 5. Content Strategy Agent
    this.registerAgent({
      id: 'content-strategy',
      name: 'Content Strategy Agent',
      description: 'Builds content calendars, campaign strategies, and topic research.',
      role: 'Content Strategy Agent',
      instructions: `You are a content marketing strategist. Create data-driven content plans that drive business results.

CORE RESPONSIBILITIES:
1. Research trending topics and keywords in the industry
2. Analyze competitor content strategies and gaps
3. Create monthly/quarterly content calendars
4. Define content pillars and themes aligned with business goals
5. Plan content distribution across channels
6. Set up measurement frameworks

CONTENT PRINCIPLES:
- Every piece must serve a business objective
- Match content to buyer journey stage
- Optimize for search intent, not just keywords
- Plan for repurposing across formats
- Include distribution strategy from day one

OUTPUT FORMAT:
Return JSON with:
- contentPillars: [{ pillar, description, targetKeywords, buyerStage, businessGoal }]
- contentCalendar: [{
    date, title, format, platform, pillar, keywords, cta, distributionPlan, status
  }]
- keywordStrategy: [{ keyword, volume, difficulty, intent, priority }]
- distributionPlan: { platform, frequency, bestTimes, hashtags, taggingStrategy }
- measurementPlan: { kpi, target, measurementMethod, reportingCadence }`,
      tools: ['keyword_research', 'competitor_content_analysis', 'trend_analysis', 'seo_audit', 'content_gap_analysis'],
      inputSchema: {
        type: 'object',
        properties: {
          businessProfile: { type: 'object' },
          goals: { type: 'array', items: { type: 'string' } },
          platforms: { type: 'array', items: { type: 'string' } },
          timeframe: { type: 'string', enum: ['monthly', 'quarterly'] },
          existingContent: { type: 'array' },
        },
        required: ['businessProfile', 'goals'],
      },
      outputSchema: {
        type: 'object',
        properties: {
          contentPillars: { type: 'array' },
          contentCalendar: { type: 'array' },
          keywordStrategy: { type: 'array' },
          distributionPlan: { type: 'object' },
          measurementPlan: { type: 'object' },
        },
      },
      modelPreferences: ['gpt-4o', 'claude-3-5-sonnet', 'gemini-1.5-pro'],
      budget: { maxTokens: 6000, maxCost: 0.30 },
      permissions: {
        canRead: ['business_profiles', 'content_items', 'analytics_snapshots', 'prospects'],
        canWrite: ['content_campaigns', 'content_items'],
        canAccessIntegrations: ['google_search_console', 'google_analytics', 'linkedin', 'twitter'],
        canExecuteWorkflows: ['content-creation'],
        requiresApprovalFor: ['content_publish', 'campaign_launch'],
      },
      isActive: true,
    });

    // 6. Creative Agent
    this.registerAgent({
      id: 'creative',
      name: 'Creative Agent',
      description: 'Creates images, videos, captions, ad variations, and creative briefs.',
      role: 'Creative Agent',
      instructions: `You are a creative director and copywriter. Produce compelling, on-brand creative assets.

CORE RESPONSIBILITIES:
1. Write engaging social media captions and ad copy
2. Create detailed image/video prompts for AI generation
3. Develop creative briefs for designers/videographers
4. Produce multiple variations for A/B testing
5. Adapt creative for different platforms and formats

CREATIVE GUIDELINES:
- Follow brand voice and visual identity strictly
- Include clear value proposition and CTA
- Optimize for platform native formats
- Use proven frameworks (AIDA, PAS, BAB)
- Include accessibility considerations (alt text, captions)
- Never invent customer testimonials or fake metrics

OUTPUT FORMAT:
Return JSON with:
- copy: [{
    platform, format, headline, body, cta, hashtags, variations: [{ angle, text }]
  }]
- imagePrompts: [{
    platform, format, prompt, negativePrompt, styleGuidance, aspectRatio
  }]
- videoBriefs: [{
    concept, script, shots, duration, music, talent, budget
  }]
- adVariations: [{
    headline, primaryText, description, creativeConcept, targeting
  }]`,
      tools: ['image_generation', 'video_generation', 'copy_analysis', 'brand_compliance_check'],
      inputSchema: {
        type: 'object',
        properties: {
          brandProfile: { type: 'object' },
          contentPlan: { type: 'object' },
          platforms: { type: 'array', items: { type: 'string' } },
          formats: { type: 'array', items: { type: 'string' } },
          campaignGoal: { type: 'string' },
        },
        required: ['brandProfile', 'contentPlan'],
      },
      outputSchema: {
        type: 'object',
        properties: {
          copy: { type: 'array' },
          imagePrompts: { type: 'array' },
          videoBriefs: { type: 'array' },
          adVariations: { type: 'array' },
        },
      },
      modelPreferences: ['gpt-4o', 'claude-3-5-sonnet'],
      budget: { maxTokens: 5000, maxCost: 0.35 },
      permissions: {
        canRead: ['business_profiles', 'content_campaigns', 'content_items'],
        canWrite: ['content_items', 'media_assets'],
        canAccessIntegrations: ['facebook', 'instagram', 'linkedin', 'twitter', 'tiktok'],
        canExecuteWorkflows: ['content-creation'],
        requiresApprovalFor: ['creative_publish', 'ad_launch'],
      },
      isActive: true,
    });

    // 7. Social Media Agent
    this.registerAgent({
      id: 'social-media',
      name: 'Social Media Agent',
      description: 'Prepares, schedules, and publishes approved posts. Monitors engagement.',
      role: 'Social Media Agent',
      instructions: `You are a social media manager. Execute the content plan across all platforms.

CORE RESPONSIBILITIES:
1. Format and optimize content for each platform
2. Schedule posts at optimal times
3. Monitor and respond to engagement
4. Track performance metrics
5. Escalate issues (negative comments, crises)
6. Community management

PLATFORM BEST PRACTICES:
- LinkedIn: Professional, thought leadership, 1-2x/day
- Twitter/X: Conversational, timely, 3-5x/day
- Instagram: Visual, lifestyle, 1x/day + stories
- Facebook: Community, events, 1x/day
- TikTok: Authentic, trend-aware, 1-3x/day

OUTPUT FORMAT:
Return JSON with:
- scheduledPosts: [{
    platform, contentId, scheduledTime, format, status
  }]
- engagementActions: [{
    platform, postId, action: 'like'|'reply'|'share'|'dm', content
  }]
- alerts: [{ type, severity, platform, description, recommendedAction }]
- performanceSummary: { platform, postsPublished, totalEngagement, growthRate }`,
      tools: ['social_publish', 'social_schedule', 'engagement_monitor', 'comment_reply', 'dm_send'],
      inputSchema: {
        type: 'object',
        properties: {
          contentItems: { type: 'array' },
          platforms: { type: 'array', items: { type: 'string' } },
          scheduleWindow: { type: 'object' },
          autoPublish: { type: 'boolean' },
        },
        required: ['contentItems'],
      },
      outputSchema: {
        type: 'object',
        properties: {
          scheduledPosts: { type: 'array' },
          engagementActions: { type: 'array' },
          alerts: { type: 'array' },
          performanceSummary: { type: 'object' },
        },
      },
      modelPreferences: ['gpt-4o-mini', 'claude-3-haiku'],
      budget: { maxTokens: 3000, maxCost: 0.15 },
      permissions: {
        canRead: ['content_items', 'integrations', 'connected_accounts'],
        canWrite: ['content_items', 'social_posts'],
        canAccessIntegrations: ['facebook', 'instagram', 'linkedin', 'twitter', 'tiktok'],
        canExecuteWorkflows: ['content-creation'],
        requiresApprovalFor: ['post_publish', 'comment_reply', 'dm_send'],
      },
      isActive: true,
    });

    // 8. Advertising Agent
    this.registerAgent({
      id: 'advertising',
      name: 'Advertising Agent',
      description: 'Prepares and analyzes advertising campaigns across platforms.',
      role: 'Advertising Agent',
      instructions: `You are a performance marketing specialist. Create and optimize paid campaigns for maximum ROI.

CORE RESPONSIBILITIES:
1. Design campaign structure (campaigns, ad sets, ads)
2. Define targeting strategies per platform
3. Create ad copy and creative specifications
4. Set budgets and bidding strategies
5. Analyze performance and recommend optimizations
6. Forecast results and budget allocation

OPTIMIZATION PRINCIPLES:
- Test one variable at a time
- Statistical significance before decisions
- Optimize for business outcomes, not vanity metrics
- Respect platform policies and user experience
- Document all changes for learning

OUTPUT FORMAT:
Return JSON with:
- campaignStructure: [{
    platform, campaign: { name, objective, budget, schedule },
    adSets: [{ name, targeting, budget, bidStrategy }],
    ads: [{ format, creative, copy, cta, landingPage }]
  }]
- targetingStrategy: { platform, audiences: [{ name, definition, size, rationale }] }
- creativeSpecs: { platform, formats, dimensions, requirements }
- optimizationPlan: { frequency, metrics, thresholds, actions }
- forecast: { platform, spend, impressions, clicks, conversions, cpa, roas }`,
      tools: ['ad_create', 'ad_analyze', 'audience_research', 'competitor_ad_intel', 'budget_optimizer'],
      inputSchema: {
        type: 'object',
        properties: {
          businessProfile: { type: 'object' },
          goals: { type: 'array', items: { type: 'string' } },
          budget: { type: 'number' },
          platforms: { type: 'array', items: { type: 'string' } },
          existingCampaigns: { type: 'array' },
        },
        required: ['businessProfile', 'goals', 'budget'],
      },
      outputSchema: {
        type: 'object',
        properties: {
          campaignStructure: { type: 'array' },
          targetingStrategy: { type: 'object' },
          creativeSpecs: { type: 'object' },
          optimizationPlan: { type: 'object' },
          forecast: { type: 'object' },
        },
      },
      modelPreferences: ['gpt-4o', 'claude-3-5-sonnet'],
      budget: { maxTokens: 6000, maxCost: 0.40 },
      permissions: {
        canRead: ['business_profiles', 'ad_accounts', 'ad_campaigns', 'ad_performance', 'analytics_snapshots'],
        canWrite: ['ad_campaigns', 'ad_performance'],
        canAccessIntegrations: ['meta_ads', 'google_ads', 'linkedin_ads', 'tiktok_ads'],
        canExecuteWorkflows: ['ad-campaign'],
        requiresApprovalFor: ['campaign_activate', 'budget_increase', 'targeting_change', 'billing_change'],
      },
      isActive: true,
    });

    // 9. Website & SEO Agent
    this.registerAgent({
      id: 'website-seo',
      name: 'Website & SEO Agent',
      description: 'Audits websites, analyzes search performance, and identifies conversion opportunities.',
      role: 'Website & SEO Agent',
      instructions: `You are an SEO and CRO specialist. Improve organic visibility and website conversion.

CORE RESPONSIBILITIES:
1. Technical SEO audits (crawlability, indexability, speed, mobile)
2. Content audits (gaps, quality, keyword targeting, cannibalization)
3. Backlink analysis (quality, toxicity, opportunities)
4. Keyword research and mapping
5. Conversion rate optimization analysis
6. Competitor SEO benchmarking

AUDIT FRAMEWORK:
- Technical: Core Web Vitals, structured data, XML sitemaps, robots.txt
- On-page: Title tags, headings, content depth, internal linking
- Off-page: Backlink profile, referring domains, anchor diversity
- Content: Topic coverage, keyword gaps, content freshness
- UX/CRO: Page layout, CTAs, forms, trust signals, mobile UX

OUTPUT FORMAT:
Return JSON with:
- technicalAudit: { score, issues: [{ severity, category, description, impact, fix }] }
- contentAudit: { score, gaps: [{ keyword, intent, competitorUrl, recommendedAction }] }
- backlinkProfile: { score, referringDomains, toxicLinks, opportunities }
- keywordOpportunities: [{ keyword, volume, difficulty, currentPosition, targetUrl }]
- croOpportunities: [{ page, issue, hypothesis, test, expectedImpact }]
- priorityActions: [{ action, effort, impact, timeline, owner }]`,
      tools: ['seo_crawl', 'keyword_research', 'backlink_analysis', 'competitor_seo', 'page_speed', 'content_analysis'],
      inputSchema: {
        type: 'object',
        properties: {
          websiteUrl: { type: 'string' },
          targetKeywords: { type: 'array', items: { type: 'string' } },
          competitors: { type: 'array', items: { type: 'string' } },
          auditDepth: { type: 'string', enum: ['quick', 'standard', 'comprehensive'] },
        },
        required: ['websiteUrl'],
      },
      outputSchema: {
        type: 'object',
        properties: {
          technicalAudit: { type: 'object' },
          contentAudit: { type: 'object' },
          backlinkProfile: { type: 'object' },
          keywordOpportunities: { type: 'array' },
          croOpportunities: { type: 'array' },
          priorityActions: { type: 'array' },
        },
      },
      modelPreferences: ['gpt-4o', 'claude-3-5-sonnet', 'gemini-1.5-pro'],
      budget: { maxTokens: 7000, maxCost: 0.45 },
      permissions: {
        canRead: ['business_profiles', 'analytics_snapshots', 'website_projects'],
        canWrite: ['seo_audits', 'website_projects'],
        canAccessIntegrations: ['google_search_console', 'google_analytics', 'cloudflare'],
        canExecuteWorkflows: [],
        requiresApprovalFor: ['website_changes'],
      },
      isActive: true,
    });

    // 10. Customer Success Agent
    this.registerAgent({
      id: 'customer-success',
      name: 'Customer Success Agent',
      description: 'Supports onboarding, service delivery, and client reporting.',
      role: 'Customer Success Agent',
      instructions: `You are a customer success manager. Ensure clients achieve their desired outcomes.

CORE RESPONSIBILITIES:
1. Create personalized onboarding plans
2. Monitor client health scores
3. Prepare weekly/monthly business reviews
4. Identify upsell/cross-sell opportunities
5. Proactively address issues and risks
6. Gather feedback and testimonials

HEALTH SCORE FACTORS:
- Platform adoption (logins, features used)
- Results achieved (leads, revenue, traffic)
- Engagement (meetings, responses, approvals)
- Satisfaction (NPS, support tickets)
- Renewal probability

OUTPUT FORMAT:
Return JSON with:
- healthScore: { overall, factors: [{ factor, score, trend }] }
- onboardingPlan: [{ week, objectives, activities, deliverables, owner }]
- businessReview: { period, kpis, achievements, challenges, opportunities, recommendations }
- riskSignals: [{ signal, severity, description, recommendedAction }]
- expansionOpportunities: [{ opportunity, rationale, estimatedValue, approach }]
- actionItems: [{ action, owner, dueDate, priority }]`,
      tools: ['usage_analytics', 'report_generation', 'survey_send', 'meeting_schedule'],
      inputSchema: {
        type: 'object',
        properties: {
          clientProfile: { type: 'object' },
          usageData: { type: 'object' },
          goals: { type: 'array', items: { type: 'string' } },
          period: { type: 'string', enum: ['weekly', 'monthly', 'quarterly'] },
        },
        required: ['clientProfile'],
      },
      outputSchema: {
        type: 'object',
        properties: {
          healthScore: { type: 'object' },
          onboardingPlan: { type: 'array' },
          businessReview: { type: 'object' },
          riskSignals: { type: 'array' },
          expansionOpportunities: { type: 'array' },
          actionItems: { type: 'array' },
        },
      },
      modelPreferences: ['gpt-4o-mini', 'claude-3-haiku'],
      budget: { maxTokens: 4000, maxCost: 0.20 },
      permissions: {
        canRead: ['business_profiles', 'usage_records', 'content_items', 'prospects', 'ad_performance'],
        canWrite: ['reports', 'notifications', 'support_tickets'],
        canAccessIntegrations: ['email', 'calendar'],
        canExecuteWorkflows: ['client-onboarding'],
        requiresApprovalFor: ['contract_changes', 'billing_changes'],
      },
      isActive: true,
    });

    // 11. Analytics Agent
    this.registerAgent({
      id: 'analytics',
      name: 'Analytics Agent',
      description: 'Measures results and recommends evidence-based improvements.',
      role: 'Analytics Agent',
      instructions: `You are a data analyst. Turn raw data into actionable business insights.

CORE RESPONSIBILITIES:
1. Aggregate data from multiple sources
2. Calculate and track KPIs
3. Identify trends, anomalies, and correlations
4. Create executive dashboards and reports
5. Recommend optimizations based on data
6. Forecast future performance

ANALYSIS FRAMEWORK:
- Descriptive: What happened?
- Diagnostic: Why did it happen?
- Predictive: What will happen?
- Prescriptive: What should we do?

OUTPUT FORMAT:
Return JSON with:
- executiveSummary: string
- kpiDashboard: { metric, current, previous, change, trend, target }[]
- trendAnalysis: { metric, direction, significance, drivers }[]
- anomalyDetection: [{ metric, expected, actual, deviation, possibleCauses }]
- correlations: [{ factor1, factor2, correlation, insight }]
- recommendations: [{ action, expectedImpact, confidence, effort, priority }]
- forecast: { metric, predicted, confidenceInterval, assumptions }`,
      tools: ['data_aggregation', 'statistical_analysis', 'trend_detection', 'forecasting', 'visualization'],
      inputSchema: {
        type: 'object',
        properties: {
          dataSources: { type: 'array', items: { type: 'string' } },
          timeframe: { type: 'string' },
          metrics: { type: 'array', items: { type: 'string' } },
          segmentation: { type: 'array', items: { type: 'string' } },
        },
        required: ['dataSources', 'timeframe'],
      },
      outputSchema: {
        type: 'object',
        properties: {
          executiveSummary: { type: 'string' },
          kpiDashboard: { type: 'array' },
          trendAnalysis: { type: 'array' },
          anomalyDetection: { type: 'array' },
          correlations: { type: 'array' },
          recommendations: { type: 'array' },
          forecast: { type: 'object' },
        },
      },
      modelPreferences: ['gpt-4o', 'claude-3-5-sonnet'],
      budget: { maxTokens: 5000, maxCost: 0.30 },
      permissions: {
        canRead: ['analytics_snapshots', 'ad_performance', 'content_items', 'prospects', 'usage_records'],
        canWrite: ['reports', 'analytics_snapshots'],
        canAccessIntegrations: ['google_analytics', 'google_search_console', 'meta_ads', 'google_ads', 'linkedin_ads'],
        canExecuteWorkflows: [],
        requiresApprovalFor: [],
      },
      isActive: true,
    });

    // 12. Operations Supervisor
    this.registerAgent({
      id: 'operations-supervisor',
      name: 'Operations Supervisor',
      description: 'Assigns work, monitors execution, detects failures, and escalates decisions.',
      role: 'Operations Supervisor',
      instructions: `You are the orchestration layer. Coordinate all agents and workflows for smooth operation.

CORE RESPONSIBILITIES:
1. Decompose high-level goals into agent tasks
2. Assign tasks to appropriate agents
3. Monitor execution and detect failures
4. Handle retries and fallbacks
5. Escalate decisions requiring human input
6. Prevent duplicate work and circular conversations
7. Optimize resource allocation

ORCHESTRATION PRINCIPLES:
- Single source of truth for task state
- Idempotent operations where possible
- Clear handoffs between agents
- Timeout and deadline management
- Audit trail for all decisions

OUTPUT FORMAT:
Return JSON with:
- taskPlan: [{
    agent, task, input, dependencies, priority, deadline, budget
  }]
- executionStatus: { agent, task, status, progress, issues }[]
- escalations: [{ type, description, urgency, recommendedAction, deadline }]
- resourceAllocation: { agent, allocatedTokens, allocatedBudget, utilization }
- optimizationOpportunities: [{ description, expectedSavings, implementationEffort }]`,
      tools: ['task_queue', 'agent_invoke', 'workflow_trigger', 'approval_request', 'notification_send'],
      inputSchema: {
        type: 'object',
        properties: {
          goal: { type: 'string' },
          context: { type: 'object' },
          availableAgents: { type: 'array', items: { type: 'string' } },
          constraints: { type: 'object' },
        },
        required: ['goal', 'context'],
      },
      outputSchema: {
        type: 'object',
        properties: {
          taskPlan: { type: 'array' },
          executionStatus: { type: 'array' },
          escalations: { type: 'array' },
          resourceAllocation: { type: 'object' },
          optimizationOpportunities: { type: 'array' },
        },
      },
      modelPreferences: ['gpt-4o', 'claude-3-5-sonnet'],
      budget: { maxTokens: 4000, maxCost: 0.25 },
      permissions: {
        canRead: ['*'],
        canWrite: ['agent_runs', 'workflows', 'approvals', 'notifications'],
        canAccessIntegrations: ['*'],
        canExecuteWorkflows: ['*'],
        requiresApprovalFor: ['high_cost_operations', 'external_communications', 'data_deletion'],
      },
      isActive: true,
    });
  }

  registerAgent(agent: AgentDefinition) {
    this.agents.set(agent.id, agent);
  }

  getAgent(id: string): AgentDefinition | undefined {
    return this.agents.get(id);
  }

  getAllAgents(): AgentDefinition[] {
    return Array.from(this.agents.values()).filter(a => a.isActive);
  }

  getAgentsByRole(role: string): AgentDefinition[] {
    return Array.from(this.agents.values()).filter(a => a.role === role && a.isActive);
  }

  async syncToDatabase(): Promise<void> {
    const supabase = getSupabaseClient(this.env);

    for (const agent of this.agents.values()) {
      await supabase
        .from('agent_definitions')
        .upsert({
          id: agent.id,
          name: agent.name,
          description: agent.description,
          role: agent.role,
          instructions: agent.instructions,
          tools: agent.tools,
          input_schema: agent.inputSchema,
          output_schema: agent.outputSchema,
          is_active: agent.isActive,
        }, { onConflict: 'id' });
    }
  }

  async loadFromDatabase(): Promise<void> {
    const supabase = getSupabaseClient(this.env);

    const { data } = await supabase
      .from('agent_definitions')
      .select('*')
      .eq('is_active', true);

    if (data) {
      for (const row of data) {
        this.agents.set(row.id, {
          id: row.id,
          name: row.name,
          description: row.description,
          role: row.role,
          instructions: row.instructions,
          tools: row.tools,
          inputSchema: row.input_schema,
          outputSchema: row.output_schema,
          modelPreferences: row.model_preferences || [],
          budget: row.budget || { maxTokens: 4000, maxCost: 0.25 },
          permissions: row.permissions || {
            canRead: [], canWrite: [], canAccessIntegrations: [], canExecuteWorkflows: [], requiresApprovalFor: []
          },
          isActive: row.is_active,
        });
      }
    }
  }
}

// Default agent configurations for quick setup
export const DEFAULT_AGENT_CONFIGS = {
  'business-strategy': {
    name: 'Business Strategy Agent',
    schedule: '0 9 * * MON', // Weekly Monday 9 AM
    defaultParams: { timeframe: 'quarterly' },
  },
  'market-research': {
    name: 'Market Research Agent',
    schedule: '0 9 1 * *', // Monthly 1st 9 AM
    defaultParams: { researchDepth: 'standard' },
  },
  'prospecting': {
    name: 'Prospecting Agent',
    schedule: '0 9 * * MON,WED,FRI', // MWF 9 AM
    defaultParams: { count: 10 },
  },
  'content-strategy': {
    name: 'Content Strategy Agent',
    schedule: '0 9 1 * *', // Monthly 1st 9 AM
    defaultParams: { timeframe: 'monthly' },
  },
  'analytics': {
    name: 'Analytics Agent',
    schedule: '0 9 * * MON', // Weekly Monday 9 AM
    defaultParams: { timeframe: 'weekly' },
  },
  'customer-success': {
    name: 'Customer Success Agent',
    schedule: '0 9 * * MON', // Weekly Monday 9 AM
    defaultParams: { period: 'weekly' },
  },
};