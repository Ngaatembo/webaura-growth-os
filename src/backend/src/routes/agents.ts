import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { getSupabaseClient } from '../lib/supabase';
import { ModelRouter } from '../services/model-router';
import type { AppEnv } from '../lib/types';

const agentRoutes = new Hono<AppEnv>();

// Validation schemas
const runAgentSchema = z.object({
  agentId: z.string().uuid(),
  input: z.record(z.any()),
  options: z.object({
    maxTokens: z.number().optional(),
    temperature: z.number().optional(),
    modelId: z.string().optional(),
  }).optional(),
});

const createAgentSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().optional(),
  role: z.string(),
  instructions: z.string(),
  tools: z.array(z.string()).optional(),
  inputSchema: z.record(z.any()),
  outputSchema: z.record(z.any()),
});

// Model registry
const MODEL_REGISTRY = [
  {
    id: 'gpt-4o',
    provider: 'openai',
    name: 'GPT-4o',
    contextWindow: 128000,
    inputCostPer1k: 0.005,
    outputCostPer1k: 0.015,
    supportsTools: true,
    supportsVision: true,
  },
  {
    id: 'gpt-4o-mini',
    provider: 'openai',
    name: 'GPT-4o Mini',
    contextWindow: 128000,
    inputCostPer1k: 0.00015,
    outputCostPer1k: 0.0006,
    supportsTools: true,
    supportsVision: true,
  },
  {
    id: 'claude-3-5-sonnet',
    provider: 'anthropic',
    name: 'Claude 3.5 Sonnet',
    contextWindow: 200000,
    inputCostPer1k: 0.003,
    outputCostPer1k: 0.015,
    supportsTools: true,
    supportsVision: true,
  },
  {
    id: 'claude-3-haiku',
    provider: 'anthropic',
    name: 'Claude 3 Haiku',
    contextWindow: 200000,
    inputCostPer1k: 0.00025,
    outputCostPer1k: 0.00125,
    supportsTools: true,
    supportsVision: true,
  },
  {
    id: 'gemini-1.5-pro',
    provider: 'google',
    name: 'Gemini 1.5 Pro',
    contextWindow: 1000000,
    inputCostPer1k: 0.0035,
    outputCostPer1k: 0.0105,
    supportsTools: true,
    supportsVision: true,
  },
];

// Task categories with recommended models
const TASK_MODEL_MAPPING: Record<string, string[]> = {
  classification: ['gpt-4o-mini', 'claude-3-haiku', 'gemini-1.5-flash'],
  extraction: ['gpt-4o-mini', 'claude-3-haiku'],
  summarization: ['gpt-4o-mini', 'claude-3-haiku', 'gpt-4o'],
  content_generation: ['gpt-4o', 'claude-3-5-sonnet', 'gemini-1.5-pro'],
  strategy: ['gpt-4o', 'claude-3-5-sonnet', 'gemini-1.5-pro'],
  research: ['gpt-4o', 'claude-3-5-sonnet', 'gemini-1.5-pro'],
  sales_messaging: ['gpt-4o', 'claude-3-5-sonnet'],
  ad_copy: ['gpt-4o', 'claude-3-5-sonnet'],
  image_analysis: ['gpt-4o', 'claude-3-5-sonnet', 'gemini-1.5-pro'],
};

// List available models
agentRoutes.get('/models', async (c) => {
  const router = new ModelRouter(c.env);
  return c.json({ models: router.getAvailableModels() });
});

// List agent definitions
agentRoutes.get('/', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const supabase = getSupabaseClient(c.env);

  const { data: agents } = await supabase
    .from('agent_definitions')
    .select('*')
    .eq('is_active', true)
    .order('created_at', { ascending: false });

  return c.json({ agents });
});

// Get agent definition
agentRoutes.get('/:id', async (c) => {
  const id = c.req.param('id');
  const supabase = getSupabaseClient(c.env);

  const { data: agent } = await supabase
    .from('agent_definitions')
    .select('*')
    .eq('id', id)
    .eq('is_active', true)
    .single();

  if (!agent) {
    return c.json({ error: 'Agent not found' }, 404);
  }

  return c.json({ agent });
});

// Create agent definition (platform admin)
agentRoutes.post('/', zValidator('json', createAgentSchema), async (c) => {
  const payload = c.get('jwtPayload');
  if (payload?.role !== 'platform_admin') {
    return c.json({ error: 'Unauthorized' }, 403);
  }

  const agentData = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  const { data: agent, error } = await supabase
    .from('agent_definitions')
    .insert(agentData)
    .select()
    .single();

  if (error) {
    return c.json({ error: error.message }, 400);
  }

  return c.json({ agent }, 201);
});

// Run agent
agentRoutes.post('/run', zValidator('json', runAgentSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  const userId = c.get('jwtPayload')?.sub;
  if (!tenantId || !userId) {
    return c.json({ error: 'No tenant/user context' }, 400);
  }

  const { agentId, input, options } = c.req.valid('json');
  const supabase = getSupabaseClient(c.env);

  // Get agent definition
  const { data: agent, error: agentError } = await supabase
    .from('agent_definitions')
    .select('*')
    .eq('id', agentId)
    .eq('is_active', true)
    .single();

  if (agentError || !agent) {
    return c.json({ error: 'Agent not found' }, 404);
  }

  // Validate input against schema (simplified)
  // In production, use a proper JSON schema validator

  // Determine model to use
  const taskType = agent.role.toLowerCase().replace(/\s+/g, '_');
  const preferredModels = TASK_MODEL_MAPPING[taskType] || ['gpt-4o-mini'];
  const selectedModel = options?.modelId || c.env.DEFAULT_AI_MODEL;

  // Create agent run record
  const { data: run, error: runError } = await supabase
    .from('agent_runs')
    .insert({
      tenant_id: tenantId,
      agent_id: agentId,
      user_id: userId,
      input,
      status: 'running',
    })
    .select()
    .single();

  if (runError) {
    return c.json({ error: runError.message }, 400);
  }

  try {
    // Execute agent using model router
    const modelRouter = new ModelRouter(c.env);
    const result = await modelRouter.runAgent(agent, input, {
      modelId: selectedModel,
      maxTokens: options?.maxTokens,
      temperature: options?.temperature,
    });

    // Calculate cost
    const modelInfo = MODEL_REGISTRY.find(m => m.id === result.modelId);
    // Only the OpenRouter free-model router has a known $0 model-price path here.
    // Other provider pricing depends on the account tier and is left unknown, not falsely recorded as $0.
    const cost = result.provider === 'openrouter' && result.modelId === 'openrouter-free' ? 0 : modelInfo
      ? (result.usage.promptTokens / 1000) * modelInfo.inputCostPer1k +
        (result.usage.completionTokens / 1000) * modelInfo.outputCostPer1k
      : null;

    // Update run with result
    await supabase
      .from('agent_runs')
      .update({
        output: result.output,
        status: 'completed',
        tokens_used: result.usage.totalTokens,
        cost,
        duration_ms: result.durationMs,
        completed_at: new Date().toISOString(),
      })
      .eq('id', run.id);

    // Record usage
    await supabase
      .from('usage_records')
      .insert({
        tenant_id: tenantId,
        resource_type: 'agent_run',
        resource_id: run.id,
        amount: result.usage.totalTokens,
        metadata: {
          agent_id: agentId,
          model: result.modelId,
          provider: result.provider,
          cost,
        },
      });

    return c.json({
      run: {
        id: run.id,
        output: result.output,
        usage: result.usage,
        model: result.modelId,
        provider: result.provider,
        cost,
        durationMs: result.durationMs,
      },
    });
  } catch (error) {
    // Update run with error
    await supabase
      .from('agent_runs')
      .update({
        status: 'failed',
        error_message: error instanceof Error ? error.message : 'Unknown error',
        completed_at: new Date().toISOString(),
      })
      .eq('id', run.id);

    return c.json({ error: error instanceof Error ? error.message : 'Agent execution failed' }, 500);
  }
});

// List agent runs
agentRoutes.get('/runs', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const supabase = getSupabaseClient(c.env);
  const limit = parseInt(c.req.query('limit') || '50');
  const offset = parseInt(c.req.query('offset') || '0');

  const { data: runs } = await supabase
    .from('agent_runs')
    .select('*, agent_definitions(name, role)')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  return c.json({ runs });
});

// Get agent run
agentRoutes.get('/runs/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const id = c.req.param('id');
  const supabase = getSupabaseClient(c.env);

  const { data: run } = await supabase
    .from('agent_runs')
    .select('*, agent_definitions(name, role)')
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .single();

  if (!run) {
    return c.json({ error: 'Run not found' }, 404);
  }

  return c.json({ run });
});

export { agentRoutes };