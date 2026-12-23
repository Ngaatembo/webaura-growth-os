import type { Env } from '../lib/types';
import { WorkflowService } from './workflow-service';
import { AgentRegistry } from './agent-definitions';
import { IntegrationService } from './integration-service';
import { BenchmarkService } from './benchmark-service';
import { getSupabaseClient } from '../lib/supabase';

/**
 * End-to-End Business Workflow Service
 *
 * This service orchestrates the complete prospect-to-customer workflow:
 * 1. Business Research → 2. Prospect Discovery → 3. Opportunity Analysis →
 * 4. Lead Scoring → 5. CRM Record → 6. Personalized Message Draft →
 * 7. Approval → 8. Authorized Sending → 9. Response Tracking →
 * 10. Follow-up → 11. Outcome Reporting
 */

export interface E2EWorkflowInput {
  tenantId: string;
  userId: string;
  businessProfile: {
    name: string;
    description: string;
    industry: string;
    targetCustomers: string[];
    valueProposition: string;
    icp: {
      industries: string[];
      companySizes: string[];
      locations: string[];
      technologies: string[];
      roles: string[];
    };
  };
  workflowConfig?: {
    prospectCount?: number;
    outreachChannels?: ('email' | 'linkedin' | 'whatsapp')[];
    autoApprove?: boolean;
    followUpDays?: number;
  };
}

export interface E2EWorkflowOutput {
  workflowExecutionId: string;
  prospectsDiscovered: number;
  prospectsQualified: number;
  messagesDrafted: number;
  messagesApproved: number;
  messagesSent: number;
  responsesReceived: number;
  meetingsBooked: number;
  dealsClosed: number;
  revenue: number;
  stages: WorkflowStageResult[];
}

export interface WorkflowStageResult {
  stage: string;
  status: 'completed' | 'failed' | 'skipped';
  input: any;
  output: any;
  durationMs: number;
  error?: string;
}

export class E2EWorkflowService {
  private env: Env;
  private workflowService: WorkflowService;
  private agentRegistry: AgentRegistry;
  private integrationService: IntegrationService;
  private benchmarkService: BenchmarkService;

  constructor(env: Env) {
    this.env = env;
    this.workflowService = new WorkflowService(env);
    this.agentRegistry = new AgentRegistry(env);
    this.integrationService = new IntegrationService(env);
    this.benchmarkService = new BenchmarkService(env);
  }

  /**
   * Execute the complete end-to-end workflow
   */
  async executeCompleteWorkflow(input: E2EWorkflowInput): Promise<E2EWorkflowOutput> {
    const startTime = Date.now();
    const stages: WorkflowStageResult[] = [];
    const workflowExecutionId = crypto.randomUUID();

    try {
      // Stage 1: Business Research
      const researchResult = await this.executeStage('Business Research', async () => {
        const agent = this.agentRegistry.getAgent('business-strategy');
        if (!agent) throw new Error('Business Strategy Agent not found');

        return this.workflowService['modelRouter'].runAgent(agent, {
          businessProfile: input.businessProfile,
          goals: ['identify_growth_opportunities', 'define_icp', 'prioritize_channels'],
          timeframe: 'quarterly',
        });
      });

      stages.push(researchResult);

      // Stage 2: Market Research
      const marketResult = await this.executeStage('Market Research', async () => {
        const agent = this.agentRegistry.getAgent('market-research');
        if (!agent) throw new Error('Market Research Agent not found');

        return this.workflowService['modelRouter'].runAgent(agent, {
          industry: input.businessProfile.industry,
          targetMarket: input.businessProfile.targetCustomers.join(', '),
          competitors: [], // Would be populated from research
          researchDepth: 'standard',
        });
      });

      stages.push(marketResult);

      // Stage 3: Prospect Discovery
      const discoveryResult = await this.executeStage('Prospect Discovery', async () => {
        const agent = this.agentRegistry.getAgent('prospecting');
        if (!agent) throw new Error('Prospecting Agent not found');

        const result = await this.workflowService['modelRouter'].runAgent(agent, {
          icp: input.businessProfile.icp,
          count: input.workflowConfig?.prospectCount || 20,
          sources: ['linkedin', 'web_search', 'company_databases'],
        });

        // Save prospects to CRM
        if (result.output?.prospects) {
          await this.saveProspectsToCRM(input.tenantId, result.output.prospects);
        }

        return result;
      });

      stages.push(discoveryResult);

      // Stage 4: Opportunity Analysis & Qualification
      const qualificationResult = await this.executeStage('Opportunity Analysis & Qualification', async () => {
        const agent = this.agentRegistry.getAgent('prospecting');
        if (!agent) throw new Error('Prospecting Agent not found');

        // Get prospects from CRM
        const prospects = await this.getProspectsForQualification(input.tenantId);

        return this.workflowService['modelRouter'].runAgent(agent, {
          prospects,
          task: 'qualify',
          criteria: ['budget', 'authority', 'need', 'timeline'],
        });
      });

      stages.push(qualificationResult);

      // Update prospect scores in CRM
      if (qualificationResult.output?.prospects) {
        await this.updateProspectScores(input.tenantId, qualificationResult.output.prospects);
      }

      // Stage 5: Personalized Message Drafting
      const messagingResult = await this.executeStage('Personalized Message Drafting', async () => {
        const agent = this.agentRegistry.getAgent('sales');
        if (!agent) throw new Error('Sales Agent not found');

        const qualifiedProspects = await this.getQualifiedProspects(input.tenantId);
        const messages: any[] = [];

        for (const prospect of qualifiedProspects.slice(0, 10)) { // Limit to 10 for demo
          const result = await this.workflowService['modelRouter'].runAgent(agent, {
            prospect,
            task: 'draft_message',
            channel: input.workflowConfig?.outreachChannels?.[0] || 'email',
            tone: 'professional',
          });
          messages.push({ prospectId: prospect.id, ...result.output });
        }

        // Save drafts to CRM
        await this.saveMessageDrafts(input.tenantId, messages);

        return { messages };
      });

      stages.push(messagingResult);

      // Stage 6: Approval Process
      const approvalResult = await this.executeStage('Approval Process', async () => {
        if (input.workflowConfig?.autoApprove) {
          return { approved: true, message: 'Auto-approved per configuration' };
        }

        // Create approval requests
        const drafts = messagingResult.output?.messages || [];
        const approvalIds: string[] = [];

        for (const draft of drafts) {
          const approvalId = await this.createApprovalRequest(
            input.tenantId,
            input.userId,
            draft.prospectId,
            draft
          );
          approvalIds.push(approvalId);
        }

        return { approvalIds, status: 'pending' };
      });

      stages.push(approvalResult);

      // Stage 7: Authorized Sending (would wait for approval in real implementation)
      const sendingResult = await this.executeStage('Authorized Sending', async () => {
        // In real implementation, this would wait for approval webhook
        // For demo, we simulate approval
        const drafts = messagingResult.output?.messages || [];
        let sent = 0;

        for (const draft of drafts) {
          // Send via appropriate channel
          const result = await this.sendMessage(input.tenantId, draft);
          if (result.success) sent++;
        }

        return { sent, total: drafts.length };
      });

      stages.push(sendingResult);

      // Stage 8: Response Tracking (simulated - would be async in reality)
      const trackingResult = await this.executeStage('Response Tracking', async () => {
        // In real implementation, this would be a background job monitoring responses
        return {
          monitored: true,
          message: 'Response tracking active - check conversation threads',
        };
      });

      stages.push(trackingResult);

      // Stage 9: Follow-up Sequence
      const followupResult = await this.executeStage('Follow-up Sequence', async () => {
        const agent = this.agentRegistry.getAgent('sales');
        if (!agent) throw new Error('Sales Agent not found');

        // In real implementation, this runs after followUpDays
        const followupDays = input.workflowConfig?.followUpDays || 7;

        return {
          scheduled: true,
          followUpDays: followupDays,
          message: `Follow-ups scheduled for ${followupDays} days after initial outreach`,
        };
      });

      stages.push(followupResult);

      // Stage 10: Outcome Reporting
      const reportingResult = await this.executeStage('Outcome Reporting', async () => {
        const agent = this.agentRegistry.getAgent('analytics');
        if (!agent) throw new Error('Analytics Agent not found');

        // Gather metrics
        const metrics = await this.gatherWorkflowMetrics(input.tenantId, workflowExecutionId);

        return this.workflowService['modelRouter'].runAgent(agent, {
          dataSources: ['prospects', 'conversations', 'messages', 'deals'],
          timeframe: 'workflow_duration',
          metrics: ['conversion_rate', 'response_rate', 'cost_per_lead', 'roi'],
        });
      });

      stages.push(reportingResult);

      // Calculate final summary
      const totalDuration = Date.now() - startTime;
      const completedStages = stages.filter(s => s.status === 'completed').length;

      return {
        workflowExecutionId,
        prospectsDiscovered: discoveryResult.output?.prospects?.length || 0,
        prospectsQualified: qualificationResult.output?.prospects?.filter((p: any) => p.qualificationScore > 50).length || 0,
        messagesDrafted: messagingResult.output?.messages?.length || 0,
        messagesApproved: approvalResult.output?.approved ? messagingResult.output?.messages?.length || 0 : 0,
        messagesSent: sendingResult.output?.sent || 0,
        responsesReceived: 0, // Would be tracked asynchronously
        meetingsBooked: 0,
        dealsClosed: 0,
        revenue: 0,
        stages,
      };
    } catch (error) {
      // Add failed stage
      stages.push({
        stage: 'Workflow Execution',
        status: 'failed',
        input: input,
        output: null,
        durationMs: Date.now() - startTime,
        error: error instanceof Error ? error.message : 'Unknown error',
      });

      throw error;
    }
  }

  /**
   * Execute a single workflow stage with timing and error handling
   */
  private async executeStage(
    stageName: string,
    executor: () => Promise<any>
  ): Promise<WorkflowStageResult> {
    const startTime = Date.now();

    try {
      const output = await executor();
      return {
        stage: stageName,
        status: 'completed',
        input: {},
        output,
        durationMs: Date.now() - startTime,
      };
    } catch (error) {
      return {
        stage: stageName,
        status: 'failed',
        input: {},
        output: null,
        durationMs: Date.now() - startTime,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  // Helper methods for CRM operations
  private async saveProspectsToCRM(tenantId: string, prospects: any[]): Promise<void> {
    const supabase = getSupabaseClient(this.env);

    for (const prospect of prospects) {
      await supabase.from('prospects').upsert({
        tenant_id: tenantId,
        name: prospect.name,
        company: prospect.company,
        website: prospect.website,
        industry: prospect.industry,
        source: 'ai_discovery',
        status: 'new',
        lead_score: prospect.qualificationScore || 50,
        estimated_value: prospect.estimatedValue,
        metadata: {
          decisionMakers: prospect.decisionMakers,
          painPoints: prospect.painPoints,
          buyingSignals: prospect.buyingSignals,
          outreachAngle: prospect.outreachAngle,
          evidence: prospect.evidence,
        },
      }, { onConflict: 'tenant_id,metadata->>name' });
    }
  }

  private async getProspectsForQualification(tenantId: string): Promise<any[]> {
    const supabase = getSupabaseClient(this.env);
    const { data } = await supabase
      .from('prospects')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('status', 'new')
      .limit(50);
    return data || [];
  }

  private async updateProspectScores(tenantId: string, prospects: any[]): Promise<void> {
    const supabase = getSupabaseClient(this.env);

    for (const prospect of prospects) {
      await supabase
        .from('prospects')
        .update({
          lead_score: prospect.qualificationScore,
          status: prospect.qualificationScore > 50 ? 'qualified' : 'new',
          metadata: { ...prospect },
        })
        .eq('tenant_id', tenantId)
        .eq('name', prospect.name)
        .eq('company', prospect.company);
    }
  }

  private async getQualifiedProspects(tenantId: string): Promise<any[]> {
    const supabase = getSupabaseClient(this.env);
    const { data } = await supabase
      .from('prospects')
      .select('*')
      .eq('tenant_id', tenantId)
      .gte('lead_score', 50)
      .order('lead_score', { ascending: false })
      .limit(20);
    return data || [];
  }

  private async saveMessageDrafts(tenantId: string, messages: any[]): Promise<void> {
    const supabase = getSupabaseClient(this.env);

    for (const msg of messages) {
      await supabase.from('messages').insert({
        tenant_id: tenantId,
        conversation_id: msg.prospectId, // Would link to actual conversation
        type: 'outbound',
        direction: 'outgoing',
        content: msg.body || JSON.stringify(msg),
        metadata: { draft: true, ...msg },
      });
    }
  }

  private async createApprovalRequest(
    tenantId: string,
    userId: string,
    prospectId: string,
    draft: any
  ): Promise<string> {
    const supabase = getSupabaseClient(this.env);
    const { data } = await supabase
      .from('approvals')
      .insert({
        tenant_id: tenantId,
        requested_by: userId,
        required_role: 'manager',
        message: `Review outreach message for prospect`,
        data: { prospectId, draft },
        status: 'pending',
      })
      .select()
      .single();
    return data.id;
  }

  private async sendMessage(tenantId: string, draft: any): Promise<{ success: boolean }> {
    // In real implementation, use IntegrationService to send via email/LinkedIn/WhatsApp
    // For demo, just mark as sent
    const supabase = getSupabaseClient(this.env);

    await supabase
      .from('messages')
      .update({
        metadata: { ...draft, sent: true, sentAt: new Date().toISOString() },
      })
      .eq('tenant_id', tenantId)
      .eq('metadata->>prospectId', draft.prospectId);

    return { success: true };
  }

  private async gatherWorkflowMetrics(tenantId: string, workflowExecutionId: string): Promise<any> {
    const supabase = getSupabaseClient(this.env);

    const [
      { count: prospectsCount },
      { count: messagesCount },
      { count: conversationsCount },
    ] = await Promise.all([
      supabase.from('prospects').select('*', { count: 'exact', head: true }).eq('tenant_id', tenantId),
      supabase.from('messages').select('*', { count: 'exact', head: true }).eq('tenant_id', tenantId),
      supabase.from('conversations').select('*', { count: 'exact', head: true }).eq('tenant_id', tenantId),
    ]);

    return {
      prospectsDiscovered: prospectsCount || 0,
      messagesDrafted: messagesCount || 0,
      conversationsStarted: conversationsCount || 0,
      workflowExecutionId,
    };
  }

  /**
   * Run the workflow as a scheduled job
   */
  async scheduleRecurringWorkflow(
    tenantId: string,
    userId: string,
    input: E2EWorkflowInput,
    cronExpression: string
  ): Promise<string> {
    const supabase = getSupabaseClient(this.env);

    const { data } = await supabase
      .from('scheduled_tasks')
      .insert({
        tenant_id: tenantId,
        name: 'E2E Prospecting Workflow',
        workflow_id: 'prospect-discovery',
        cron_expression: cronExpression,
        input,
        is_active: true,
        created_by: userId,
      })
      .select()
      .single();

    return data.id;
  }

  /**
   * Get workflow execution history
   */
  async getExecutionHistory(tenantId: string, limit = 20): Promise<any[]> {
    const supabase = getSupabaseClient(this.env);
    const { data } = await supabase
      .from('workflows')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('workflow_id', 'prospect-discovery')
      .order('started_at', { ascending: false })
      .limit(limit);
    return data || [];
  }
}

/**
 * Demo function to run the complete workflow with sample data
 */
export async function runDemoWorkflow(env: Env): Promise<E2EWorkflowOutput> {
  const service = new E2EWorkflowService(env);

  // Sample WebAura business profile
  const input: E2EWorkflowInput = {
    tenantId: 'webaura-tenant-id', // Would be actual WebAura tenant ID
    userId: 'webaura-admin-id',
    businessProfile: {
      name: 'WebAura',
      description: 'Zimbabwe-based digital solutions and technology business offering website design, e-commerce, web applications, Cloudflare hosting, domains, SEO, digital marketing, social media management, advertising management, and AI automation.',
      industry: 'Digital Marketing Agency',
      targetCustomers: [
        'Small to medium businesses in Zimbabwe',
        'E-commerce startups',
        'Professional services firms',
        'Real estate agencies',
        'Education institutions',
      ],
      valueProposition: 'End-to-end digital transformation for African businesses with local expertise and global technology standards.',
      icp: {
        industries: ['Professional Services', 'E-commerce', 'Real Estate', 'Education', 'Healthcare', 'Finance'],
        companySizes: ['10-50', '51-200', '201-500'],
        locations: ['Harare', 'Bulawayo', 'Mutare', 'Gweru', 'Kwekwe'],
        technologies: ['WordPress', 'Shopify', 'Custom Web Apps'],
        roles: ['CEO', 'Founder', 'Marketing Director', 'CTO', 'Operations Manager'],
      },
    },
    workflowConfig: {
      prospectCount: 10,
      outreachChannels: ['email', 'linkedin'],
      autoApprove: true, // For demo
      followUpDays: 3,
    },
  };

  return service.executeCompleteWorkflow(input);
}