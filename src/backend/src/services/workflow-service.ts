import type { Env } from '../lib/types';
import { IntegrationService } from './integration-service';
import { ModelRouter } from './model-router';
import { getSupabaseClient } from '../lib/supabase';

export interface WorkflowContext {
  tenantId: string;
  userId: string;
  workflowId: string;
  stepId: string;
  input: Record<string, any>;
  metadata: Record<string, any>;
}

export interface WorkflowStep {
  id: string;
  name: string;
  type: 'agent' | 'integration' | 'approval' | 'notification' | 'delay' | 'condition';
  config: Record<string, any>;
  nextSteps: string[]; // step IDs to execute on success
  errorSteps?: string[]; // step IDs to execute on failure
}

export interface WorkflowDefinition {
  id: string;
  name: string;
  description: string;
  trigger: WorkflowTrigger;
  steps: WorkflowStep[];
  version: number;
  isActive: boolean;
}

export interface WorkflowTrigger {
  type: 'manual' | 'schedule' | 'webhook' | 'event';
  config: Record<string, any>;
}

export interface WorkflowExecution {
  id: string;
  workflowId: string;
  tenantId: string;
  userId: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'paused' | 'cancelled';
  currentStep?: string;
  input: Record<string, any>;
  output?: Record<string, any>;
  error?: string;
  startedAt: string;
  completedAt?: string;
  steps: WorkflowStepExecution[];
}

export interface WorkflowStepExecution {
  stepId: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
  input: Record<string, any>;
  output?: Record<string, any>;
  error?: string;
  startedAt: string;
  completedAt?: string;
  retries: number;
}

export class WorkflowService {
  private env: Env;
  private integrationService: IntegrationService;
  private modelRouter: ModelRouter;
  private workflowDefinitions: Map<string, WorkflowDefinition> = new Map();

  constructor(env: Env) {
    this.env = env;
    this.integrationService = new IntegrationService(env);
    this.modelRouter = new ModelRouter(env);
    this.registerBuiltinWorkflows();
  }

  private registerBuiltinWorkflows() {
    // Prospect Discovery & Qualification Workflow
    this.registerWorkflow({
      id: 'prospect-discovery',
      name: 'Prospect Discovery & Qualification',
      description: 'Discover prospects, research them, qualify, and add to CRM',
      trigger: { type: 'manual', config: {} },
      version: 1,
      isActive: true,
      steps: [
        {
          id: 'discover-prospects',
          name: 'Discover Prospects',
          type: 'agent',
          config: {
            agentRole: 'Prospecting Agent',
            task: 'discover',
            params: { count: 20, criteria: 'B2B companies in target industries' },
          },
          nextSteps: ['research-prospects'],
        },
        {
          id: 'research-prospects',
          name: 'Research Prospects',
          type: 'agent',
          config: {
            agentRole: 'Market Research Agent',
            task: 'research',
            params: { depth: 'standard' },
          },
          nextSteps: ['qualify-prospects'],
        },
        {
          id: 'qualify-prospects',
          name: 'Qualify Prospects',
          type: 'agent',
          config: {
            agentRole: 'Prospecting Agent',
            task: 'qualify',
            params: { criteria: ['budget', 'authority', 'need', 'timeline'] },
          },
          nextSteps: ['save-to-crm'],
        },
        {
          id: 'save-to-crm',
          name: 'Save to CRM',
          type: 'integration',
          config: {
            action: 'create_prospects',
            platform: 'internal',
          },
          nextSteps: ['draft-outreach'],
        },
        {
          id: 'draft-outreach',
          name: 'Draft Personalized Outreach',
          type: 'agent',
          config: {
            agentRole: 'Sales Agent',
            task: 'draft_message',
            params: { channel: 'email', tone: 'professional' },
          },
          nextSteps: ['approval-required'],
        },
        {
          id: 'approval-required',
          name: 'Approval Required',
          type: 'approval',
          config: {
            approverRole: 'manager',
            message: 'Review and approve outreach messages before sending',
          },
          nextSteps: ['send-outreach'],
          errorSteps: ['revision-needed'],
        },
        {
          id: 'revision-needed',
          name: 'Revision Needed',
          type: 'agent',
          config: {
            agentRole: 'Sales Agent',
            task: 'revise_message',
            params: { feedback: '{{error}}' },
          },
          nextSteps: ['approval-required'],
        },
        {
          id: 'send-outreach',
          name: 'Send Outreach',
          type: 'integration',
          config: {
            action: 'send_messages',
            platform: 'email',
          },
          nextSteps: ['track-responses'],
        },
        {
          id: 'track-responses',
          name: 'Track Responses',
          type: 'delay',
          config: { durationDays: 7 },
          nextSteps: ['follow-up'],
        },
        {
          id: 'follow-up',
          name: 'Follow Up',
          type: 'agent',
          config: {
            agentRole: 'Sales Agent',
            task: 'draft_followup',
            params: { sequence: 2 },
          },
          nextSteps: ['approval-required-2'],
        },
        {
          id: 'approval-required-2',
          name: 'Follow-up Approval',
          type: 'approval',
          config: { approverRole: 'manager' },
          nextSteps: ['send-followup'],
        },
        {
          id: 'send-followup',
          name: 'Send Follow-up',
          type: 'integration',
          config: { action: 'send_messages', platform: 'email' },
          nextSteps: ['update-pipeline'],
        },
        {
          id: 'update-pipeline',
          name: 'Update Pipeline',
          type: 'integration',
          config: { action: 'update_prospect_status', platform: 'internal' },
          nextSteps: [],
        },
      ],
    });

    // Content Creation & Publishing Workflow
    this.registerWorkflow({
      id: 'content-creation',
      name: 'Content Creation & Publishing',
      description: 'Research topics, create content, approve, schedule, and publish',
      trigger: { type: 'manual', config: {} },
      version: 1,
      isActive: true,
      steps: [
        {
          id: 'research-topics',
          name: 'Research Topics',
          type: 'agent',
          config: {
            agentRole: 'Content Strategy Agent',
            task: 'research_topics',
            params: { count: 10, timeframe: 'weekly' },
          },
          nextSteps: ['plan-content'],
        },
        {
          id: 'plan-content',
          name: 'Plan Content Calendar',
          type: 'agent',
          config: {
            agentRole: 'Content Strategy Agent',
            task: 'create_calendar',
            params: { frequency: 'daily', platforms: ['linkedin', 'twitter', 'blog'] },
          },
          nextSteps: ['create-content'],
        },
        {
          id: 'create-content',
          name: 'Create Content',
          type: 'agent',
          config: {
            agentRole: 'Creative Agent',
            task: 'create_content',
            params: { include_images: true, include_hashtags: true },
          },
          nextSteps: ['creative-review'],
        },
        {
          id: 'creative-review',
          name: 'Creative Review',
          type: 'approval',
          config: {
            approverRole: 'approver',
            message: 'Review content for brand compliance and quality',
          },
          nextSteps: ['schedule-content'],
          errorSteps: ['revise-content'],
        },
        {
          id: 'revise-content',
          name: 'Revise Content',
          type: 'agent',
          config: {
            agentRole: 'Creative Agent',
            task: 'revise_content',
            params: { feedback: '{{error}}' },
          },
          nextSteps: ['creative-review'],
        },
        {
          id: 'schedule-content',
          name: 'Schedule Content',
          type: 'integration',
          config: {
            action: 'schedule_posts',
            platform: 'social',
          },
          nextSteps: ['monitor-engagement'],
        },
        {
          id: 'monitor-engagement',
          name: 'Monitor Engagement',
          type: 'delay',
          config: { durationDays: 1 },
          nextSteps: ['analyze-performance'],
        },
        {
          id: 'analyze-performance',
          name: 'Analyze Performance',
          type: 'agent',
          config: {
            agentRole: 'Analytics Agent',
            task: 'analyze_content',
            params: { metrics: ['engagement', 'reach', 'clicks'] },
          },
          nextSteps: ['optimize-future'],
        },
        {
          id: 'optimize-future',
          name: 'Optimize Future Content',
          type: 'agent',
          config: {
            agentRole: 'Content Strategy Agent',
            task: 'optimize_strategy',
            params: { insights: '{{output}}' },
          },
          nextSteps: [],
        },
      ],
    });

    // Advertising Campaign Workflow
    this.registerWorkflow({
      id: 'ad-campaign',
      name: 'Advertising Campaign Management',
      description: 'Plan, create, launch, and optimize advertising campaigns',
      trigger: { type: 'manual', config: {} },
      version: 1,
      isActive: true,
      steps: [
        {
          id: 'analyze-market',
          name: 'Analyze Market & Audience',
          type: 'agent',
          config: {
            agentRole: 'Advertising Agent',
            task: 'analyze_market',
            params: { platforms: ['meta', 'google'] },
          },
          nextSteps: ['plan-campaign'],
        },
        {
          id: 'plan-campaign',
          name: 'Plan Campaign Structure',
          type: 'agent',
          config: {
            agentRole: 'Advertising Agent',
            task: 'plan_campaign',
            params: { objective: 'lead_generation', budget: 'daily' },
          },
          nextSteps: ['create-creatives'],
        },
        {
          id: 'create-creatives',
          name: 'Create Ad Creatives',
          type: 'agent',
          config: {
            agentRole: 'Creative Agent',
            task: 'create_ads',
            params: { variations: 5, formats: ['image', 'video', 'carousel'] },
          },
          nextSteps: ['ad-approval'],
        },
        {
          id: 'ad-approval',
          name: 'Ad Approval',
          type: 'approval',
          config: {
            approverRole: 'manager',
            message: 'Review ad creatives, targeting, and budget before launch',
          },
          nextSteps: ['launch-campaign'],
          errorSteps: ['revise-ads'],
        },
        {
          id: 'revise-ads',
          name: 'Revise Ads',
          type: 'agent',
          config: {
            agentRole: 'Creative Agent',
            task: 'revise_ads',
            params: { feedback: '{{error}}' },
          },
          nextSteps: ['ad-approval'],
        },
        {
          id: 'launch-campaign',
          name: 'Launch Campaign',
          type: 'integration',
          config: {
            action: 'create_campaign',
            platform: 'meta_ads',
            mode: 'paused', // Always start paused
          },
          nextSteps: ['monitor-campaign'],
        },
        {
          id: 'monitor-campaign',
          name: 'Monitor Campaign',
          type: 'delay',
          config: { durationDays: 3 },
          nextSteps: ['analyze-performance'],
        },
        {
          id: 'analyze-ad-performance',
          name: 'Analyze Ad Performance',
          type: 'agent',
          config: {
            agentRole: 'Analytics Agent',
            task: 'analyze_ads',
            params: { metrics: ['cpa', 'roas', 'ctr', 'cpc'] },
          },
          nextSteps: ['optimize-campaign'],
        },
        {
          id: 'optimize-campaign',
          name: 'Optimize Campaign',
          type: 'agent',
          config: {
            agentRole: 'Advertising Agent',
            task: 'optimize_campaign',
            params: { actions: ['pause_underperforming', 'increase_budget_winners', 'refresh_creatives'] },
          },
          nextSteps: ['apply-optimizations'],
        },
        {
          id: 'apply-optimizations',
          name: 'Apply Optimizations',
          type: 'approval',
          config: {
            approverRole: 'manager',
            message: 'Approve budget increases and creative changes',
          },
          nextSteps: ['execute-optimizations'],
        },
        {
          id: 'execute-optimizations',
          name: 'Execute Optimizations',
          type: 'integration',
          config: {
            action: 'update_campaigns',
            platform: 'meta_ads',
          },
          nextSteps: ['report-results'],
        },
        {
          id: 'report-results',
          name: 'Report Results',
          type: 'agent',
          config: {
            agentRole: 'Analytics Agent',
            task: 'generate_report',
            params: { format: 'executive_summary' },
          },
          nextSteps: [],
        },
      ],
    });

    // Client Onboarding Workflow
    this.registerWorkflow({
      id: 'client-onboarding',
      name: 'Client Onboarding',
      description: 'Onboard new client, connect accounts, set up profiles, and launch initial workflows',
      trigger: { type: 'event', config: { event: 'tenant_created' } },
      version: 1,
      isActive: true,
      steps: [
        {
          id: 'create-business-profile',
          name: 'Create Business Profile',
          type: 'integration',
          config: {
            action: 'setup_business_profile',
            platform: 'internal',
          },
          nextSteps: ['connect-integrations'],
        },
        {
          id: 'connect-integrations',
          name: 'Connect Integrations',
          type: 'integration',
          config: {
            action: 'prompt_connections',
            platforms: ['facebook', 'instagram', 'linkedin', 'google_analytics', 'google_search_console'],
          },
          nextSteps: ['initial-research'],
        },
        {
          id: 'initial-research',
          name: 'Initial Business Research',
          type: 'agent',
          config: {
            agentRole: 'Business Strategy Agent',
            task: 'analyze_business',
            params: { depth: 'comprehensive' },
          },
          nextSteps: ['create-strategy'],
        },
        {
          id: 'create-strategy',
          name: 'Create Growth Strategy',
          type: 'agent',
          config: {
            agentRole: 'Business Strategy Agent',
            task: 'create_strategy',
            params: { timeframe: 'quarterly' },
          },
          nextSteps: ['setup-content-calendar'],
        },
        {
          id: 'setup-content-calendar',
          name: 'Setup Initial Content Calendar',
          type: 'agent',
          config: {
            agentRole: 'Content Strategy Agent',
            task: 'create_initial_calendar',
            params: { duration: '30_days' },
          },
          nextSteps: ['launch-prospecting'],
        },
        {
          id: 'launch-prospecting',
          name: 'Launch Prospecting',
          type: 'integration',
          config: {
            action: 'trigger_workflow',
            workflow: 'prospect-discovery',
          },
          nextSteps: ['welcome-client'],
        },
        {
          id: 'welcome-client',
          name: 'Welcome Client',
          type: 'notification',
          config: {
            channel: 'email',
            template: 'welcome',
            data: { strategy_link: '{{output.strategy_url}}' },
          },
          nextSteps: [],
        },
      ],
    });
  }

  registerWorkflow(workflow: WorkflowDefinition) {
    this.workflowDefinitions.set(workflow.id, workflow);
  }

  getWorkflow(workflowId: string): WorkflowDefinition | undefined {
    return this.workflowDefinitions.get(workflowId);
  }

  getAllWorkflows(): WorkflowDefinition[] {
    return Array.from(this.workflowDefinitions.values()).filter(w => w.isActive);
  }

  async executeWorkflow(
    workflowId: string,
    context: WorkflowContext
  ): Promise<WorkflowExecution> {
    const workflow = this.getWorkflow(workflowId);
    if (!workflow) {
      throw new Error(`Workflow ${workflowId} not found`);
    }

    const supabase = getSupabaseClient(this.env);
    const executionId = crypto.randomUUID();

    // Create execution record
    const execution: WorkflowExecution = {
      id: executionId,
      workflowId,
      tenantId: context.tenantId,
      userId: context.userId,
      status: 'running',
      input: context.input,
      startedAt: new Date().toISOString(),
      steps: workflow.steps.map(s => ({
        stepId: s.id,
        status: 'pending',
        input: {},
        retries: 0,
        startedAt: '',
      })),
    };

    await supabase
      .from('workflows')
      .insert({
        id: executionId,
        workflow_id: workflowId,
        tenant_id: context.tenantId,
        user_id: context.userId,
        status: 'running',
        input: context.input,
        current_step: workflow.steps[0]?.id,
        steps: execution.steps,
        started_at: execution.startedAt,
      });

    // Execute workflow asynchronously
    this.runWorkflowAsync(executionId, workflow, context).catch(err => {
      console.error(`Workflow ${workflowId} execution failed:`, err);
    });

    return execution;
  }

  private async runWorkflowAsync(
    executionId: string,
    workflow: WorkflowDefinition,
    context: WorkflowContext
  ): Promise<void> {
    const supabase = getSupabaseClient(this.env);
    let currentStepIndex = 0;
    const stepResults: Record<string, any> = {};

    while (currentStepIndex < workflow.steps.length) {
      const step = workflow.steps[currentStepIndex];
      const stepExecution = {
        stepId: step.id,
        status: 'running' as const,
        input: { ...context.input, ...stepResults },
        retries: 0,
        startedAt: new Date().toISOString(),
      };

      // Update step status
      await this.updateStepExecution(executionId, step.id, stepExecution);

      try {
        let output: any;

        switch (step.type) {
          case 'agent':
            output = await this.executeAgentStep(step, context, stepResults);
            break;
          case 'integration':
            output = await this.executeIntegrationStep(step, context, stepResults);
            break;
          case 'approval':
            output = await this.executeApprovalStep(step, context, stepResults);
            break;
          case 'notification':
            output = await this.executeNotificationStep(step, context, stepResults);
            break;
          case 'delay':
            output = await this.executeDelayStep(step, context, stepResults);
            break;
          case 'condition':
            output = await this.executeConditionStep(step, context, stepResults);
            break;
          default:
            throw new Error(`Unknown step type: ${step.type}`);
        }

        stepResults[step.id] = output;

        // Update step as completed
        await this.updateStepExecution(executionId, step.id, {
          ...stepExecution,
          status: 'completed',
          output,
          completedAt: new Date().toISOString(),
        });

        currentStepIndex++;
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';

        // Update step as failed
        await this.updateStepExecution(executionId, step.id, {
          ...stepExecution,
          status: 'failed',
          error: errorMessage,
          completedAt: new Date().toISOString(),
        });

        // Check for error steps
        if (step.errorSteps && step.errorSteps.length > 0) {
          // Find the error step index
          const errorStepIndex = workflow.steps.findIndex(s => step.errorSteps!.includes(s.id));
          if (errorStepIndex >= 0) {
            currentStepIndex = errorStepIndex;
            continue;
          }
        }

        // Mark workflow as failed
        await supabase
          .from('workflows')
          .update({
            status: 'failed',
            error: errorMessage,
            completed_at: new Date().toISOString(),
          })
          .eq('id', executionId);

        return;
      }
    }

    // Mark workflow as completed
    await supabase
      .from('workflows')
      .update({
        status: 'completed',
        output: stepResults,
        completed_at: new Date().toISOString(),
      })
      .eq('id', executionId);
  }

  private async executeAgentStep(
    step: WorkflowStep,
    context: WorkflowContext,
    stepResults: Record<string, any>
  ): Promise<any> {
    const agentDef = await this.getAgentDefinition(step.config.agentRole);
    if (!agentDef) {
      throw new Error(`Agent ${step.config.agentRole} not found`);
    }

    const input = {
      ...step.config.params,
      context: { ...context.input, ...stepResults },
      tenantId: context.tenantId,
    };

    const result = await this.modelRouter.runAgent(agentDef, input, {
      modelId: step.config.modelId,
    });

    return result.output;
  }

  private async executeIntegrationStep(
    step: WorkflowStep,
    context: WorkflowContext,
    stepResults: Record<string, any>
  ): Promise<any> {
    const { action, platform, ...params } = step.config;

    switch (action) {
      case 'create_prospects':
        return this.createProspectsFromResults(context.tenantId, stepResults);
      case 'send_messages':
        return this.sendMessages(context.tenantId, platform, stepResults);
      case 'schedule_posts':
        return this.schedulePosts(context.tenantId, platform, stepResults);
      case 'create_campaign':
        return this.createAdCampaign(context.tenantId, platform, stepResults, params);
      case 'update_campaigns':
        return this.updateAdCampaigns(context.tenantId, platform, stepResults);
      case 'update_prospect_status':
        return this.updateProspectStatuses(context.tenantId, stepResults);
      case 'setup_business_profile':
        return this.setupBusinessProfile(context.tenantId, stepResults);
      case 'prompt_connections':
        return this.promptIntegrations(context.tenantId, params.platforms);
      case 'trigger_workflow':
        return this.triggerWorkflow(context.tenantId, context.userId, params.workflow);
      default:
        throw new Error(`Unknown integration action: ${action}`);
    }
  }

  private async executeApprovalStep(
    step: WorkflowStep,
    context: WorkflowContext,
    stepResults: Record<string, any>
  ): Promise<any> {
    const supabase = getSupabaseClient(this.env);

    // Create approval record
    const { data: approval } = await supabase
      .from('approvals')
      .insert({
        tenant_id: context.tenantId,
        workflow_execution_id: context.workflowId,
        step_id: step.id,
        requested_by: context.userId,
        required_role: step.config.approverRole,
        message: step.config.message,
        data: stepResults,
        status: 'pending',
      })
      .select()
      .single();

    // In a real implementation, this would wait for approval via webhook/polling
    // For now, we'll simulate auto-approval for testing
    if (this.env.ENVIRONMENT === 'development') {
      await supabase
        .from('approvals')
        .update({ status: 'approved', approved_by: context.userId, approved_at: new Date().toISOString() })
        .eq('id', approval.id);

      return { approved: true, approvalId: approval.id };
    }

    // Throw error to pause workflow until approval
    throw new Error(`APPROVAL_REQUIRED:${approval.id}`);
  }

  private async executeNotificationStep(
    step: WorkflowStep,
    context: WorkflowContext,
    stepResults: Record<string, any>
  ): Promise<any> {
    const supabase = getSupabaseClient(this.env);

    await supabase
      .from('notifications')
      .insert({
        tenant_id: context.tenantId,
        user_id: context.userId,
        type: step.config.channel,
        template: step.config.template,
        data: { ...step.config.data, ...stepResults },
        status: 'pending',
      });

    return { notificationSent: true };
  }

  private async executeDelayStep(
    step: WorkflowStep,
    context: WorkflowContext,
    stepResults: Record<string, any>
  ): Promise<any> {
    // In a real implementation, this would use Cloudflare Workflows for durable delays
    // For now, we'll use a simple timeout (not suitable for production long delays)
    const durationMs = (step.config.durationDays || 1) * 86400000;
    await new Promise(resolve => setTimeout(resolve, Math.min(durationMs, 5000))); // Cap at 5s for testing
    return { delayed: true, duration: step.config.durationDays };
  }

  private async executeConditionStep(
    step: WorkflowStep,
    context: WorkflowContext,
    stepResults: Record<string, any>
  ): Promise<any> {
    const condition: string = step.config.condition;
    // Simple condition evaluation - in production use a proper expression evaluator
    const result = eval(condition.replace(/\{\{(\w+)\}\}/g, (_, key) => {
      const value = stepResults[key] || context.input[key];
      return typeof value === 'string' ? `"${value}"` : value;
    }));

    return { conditionMet: result };
  }

  // Helper methods for integration actions
  private async createProspectsFromResults(tenantId: string, stepResults: Record<string, any>) {
    const supabase = getSupabaseClient(this.env);
    const prospects = stepResults['qualify-prospects']?.prospects || [];

    for (const prospect of prospects) {
      await supabase.from('prospects').insert({
        tenant_id: tenantId,
        name: prospect.name,
        company: prospect.company,
        website: prospect.website,
        industry: prospect.industry,
        source: 'ai_discovery',
        status: 'new',
        lead_score: prospect.score || 50,
        estimated_value: prospect.estimatedValue,
        metadata: prospect,
      });
    }

    return { created: prospects.length };
  }

  private async sendMessages(tenantId: string, platform: string, stepResults: Record<string, any>) {
    // Implementation would use IntegrationService
    return { sent: 0 };
  }

  private async schedulePosts(tenantId: string, platform: string, stepResults: Record<string, any>) {
    const supabase = getSupabaseClient(this.env);
    const content = stepResults['create-content']?.content || [];

    for (const item of content) {
      await supabase.from('content_items').insert({
        tenant_id: tenantId,
        title: item.title,
        content: item.content,
        content_type: item.type || 'post',
        platform: item.platform,
        status: 'scheduled',
        scheduled_at: item.scheduledAt,
      });
    }

    return { scheduled: content.length };
  }

  private async createAdCampaign(tenantId: string, platform: string, stepResults: Record<string, any>, params: any) {
    return { campaignId: 'new-campaign-id' };
  }

  private async updateAdCampaigns(tenantId: string, platform: string, stepResults: Record<string, any>) {
    return { updated: 0 };
  }

  private async updateProspectStatuses(tenantId: string, stepResults: Record<string, any>) {
    return { updated: 0 };
  }

  private async setupBusinessProfile(tenantId: string, stepResults: Record<string, any>) {
    return { profileCreated: true };
  }

  private async promptIntegrations(tenantId: string, platforms: string[]) {
    return { prompted: platforms };
  }

  private async triggerWorkflow(tenantId: string, userId: string, workflowId: string) {
    const workflow = this.getWorkflow(workflowId);
    if (workflow) {
      await this.executeWorkflow(workflowId, {
        tenantId,
        userId,
        workflowId,
        stepId: '',
        input: {},
        metadata: {},
      });
    }
    return { triggered: workflowId };
  }

  private async getAgentDefinition(role: string) {
    const supabase = getSupabaseClient(this.env);
    const { data } = await supabase
      .from('agent_definitions')
      .select('*')
      .eq('role', role)
      .eq('is_active', true)
      .single();
    return data;
  }

  private async updateStepExecution(
    executionId: string,
    stepId: string,
    stepExecution: WorkflowStepExecution
  ): Promise<void> {
    const supabase = getSupabaseClient(this.env);

    // Get current execution
    const { data: execution } = await supabase
      .from('workflows')
      .select('steps')
      .eq('id', executionId)
      .single();

    if (execution) {
      const steps = execution.steps.map((s: any) =>
        s.stepId === stepId ? { ...s, ...stepExecution } : s
      );

      await supabase
        .from('workflows')
        .update({ steps, current_step: stepId })
        .eq('id', executionId);
    }
  }

  async getExecution(executionId: string): Promise<WorkflowExecution | null> {
    const supabase = getSupabaseClient(this.env);
    const { data } = await supabase
      .from('workflows')
      .select('*')
      .eq('id', executionId)
      .single();
    return data;
  }

  async listExecutions(tenantId: string, workflowId?: string): Promise<WorkflowExecution[]> {
    const supabase = getSupabaseClient(this.env);
    let query = supabase
      .from('workflows')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('started_at', { ascending: false });

    if (workflowId) {
      query = query.eq('workflow_id', workflowId);
    }

    const { data } = await query.limit(50);
    return data || [];
  }
}

// Cloudflare Workflow Definition (for durable workflows)
export class DurableWorkflow {
  static async run(
    env: Env,
    workflowId: string,
    input: Record<string, any>
  ): Promise<string> {
    // This would be implemented using Cloudflare Workflows
    // For now, return a placeholder
    const executionId = crypto.randomUUID();
    console.log(`Starting durable workflow ${workflowId} with execution ${executionId}`);
    return executionId;
  }
}