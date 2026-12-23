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
  research: ['gpt-oss-120b', 'gpt-4o', 'claude-3-5-sonnet', 'gemini-1.5-pro'],
  sales_messaging: ['gpt-4o', 'claude-3-5-sonnet'],
  ad_copy: ['gpt-4o', 'claude-3-5-sonnet'],
  image_analysis: ['gpt-4o', 'claude-3-5-sonnet', 'gemini-1.5-pro'],
};

// List available models
agentRoutes.get('/models', async (c) => {
  return c.json({ models: MODEL_REGISTRY });
});

// List agent definitions (D1, platform-wide)
agentRoutes.get('/', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const agents = await db.prepare('SELECT * FROM agent_definitions WHERE is_active = 1 ORDER BY created_at DESC').all();
  return c.json({ agents: agents.results || [] });
});

// Agent runs (D1). Registered before /:id so "runs" is not treated as an agent id.
agentRoutes.get('/runs', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const limit = Math.min(Math.max(parseInt(c.req.query('limit') || '50'), 1), 100);
  const offset = Math.max(parseInt(c.req.query('offset') || '0'), 0);
  const runs = await db
    .prepare('SELECT r.*, a.name AS agent_name, a.role AS agent_role FROM agent_runs r LEFT JOIN agent_definitions a ON a.id = r.agent_id WHERE r.tenant_id = ? ORDER BY r.created_at DESC LIMIT ? OFFSET ?')
    .bind(tenantId, limit, offset)
    .all();
  return c.json({
    runs: (runs.results || []).map((row: any) => {
      const { agent_name, agent_role, ...run } = row;
      return { ...run, agent_definitions: agent_name ? { name: agent_name, role: agent_role } : null };
    }),
  });
});

agentRoutes.get('/runs/:id', async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  if (!tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const row = await db
    .prepare('SELECT r.*, a.name AS agent_name, a.role AS agent_role FROM agent_runs r LEFT JOIN agent_definitions a ON a.id = r.agent_id WHERE r.id = ? AND r.tenant_id = ?')
    .bind(c.req.param('id'), tenantId)
    .first<any>();
  if (!row) {
    return c.json({ error: 'Run not found' }, 404);
  }
  const { agent_name, agent_role, ...run } = row;
  return c.json({ run: { ...run, agent_definitions: agent_name ? { name: agent_name, role: agent_role } : null } });
});

// Get agent definition (D1)
agentRoutes.get('/:id', async (c) => {
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const agent = await db.prepare('SELECT * FROM agent_definitions WHERE id = ? AND is_active = 1').bind(c.req.param('id')).first();
  if (!agent) {
    return c.json({ error: 'Agent not found' }, 404);
  }
  return c.json({ agent });
});

// Create agent definition (platform admin, D1)
agentRoutes.post('/', zValidator('json', createAgentSchema), async (c) => {
  const payload = c.get('jwtPayload');
  if (payload?.role !== 'platform_admin') {
    return c.json({ error: 'Unauthorized' }, 403);
  }
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }
  const data = c.req.valid('json');
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO agent_definitions (id, name, description, role, instructions, tools, input_schema, output_schema) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(
      id,
      data.name,
      data.description ?? null,
      data.role,
      data.instructions,
      data.tools ? JSON.stringify(data.tools) : null,
      JSON.stringify(data.inputSchema),
      JSON.stringify(data.outputSchema),
    )
    .run();
  return c.json({ agent: await db.prepare('SELECT * FROM agent_definitions WHERE id = ?').bind(id).first() }, 201);
});

// Run agent
agentRoutes.post('/run', zValidator('json', runAgentSchema), async (c) => {
  const tenantId = c.get('jwtPayload')?.tenant_id;
  const userId = c.get('jwtPayload')?.sub;
  if (!tenantId || !userId) {
    return c.json({ error: 'No tenant/user context' }, 400);
  }

  const { agentId, input, options } = c.req.valid('json');
  const db = c.env.WEBAURA_DB;
  if (!db) {
    return c.json({ error: 'D1 database is not configured' }, 503);
  }

  // Get agent definition
  const agent = await db.prepare('SELECT * FROM agent_definitions WHERE id = ? AND is_active = 1').bind(agentId).first<any>();

  if (!agent) {
    return c.json({ error: 'Agent not found' }, 404);
  }

  // Validate input against schema (simplified)
  // In production, use a proper JSON schema validator

  // Determine model to use
  const taskType = agent.role.toLowerCase().replace(/\s+/g, '_');
  const preferredModels = TASK_MODEL_MAPPING[taskType] || ['gpt-4o-mini'];
  const selectedModel = options?.modelId || preferredModels[0];

  // Create agent run record
  const runId = crypto.randomUUID();
  await db
    .prepare('INSERT INTO agent_runs (id, tenant_id, agent_id, user_id, input, status) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(runId, tenantId, agentId, userId, JSON.stringify(input), 'running')
    .run();
  const run = { id: runId };

  try {
    // Execute agent using model router
    const modelRouter = new ModelRouter(c.env);
    const result = await modelRouter.runAgent(agent, input, {
      modelId: selectedModel,
      maxTokens: options?.maxTokens,
      temperature: options?.temperature,
    });

    // Calculate cost
    const modelInfo = MODEL_REGISTRY.find(m => m.id === selectedModel);
    const cost = modelInfo
      ? (result.usage.promptTokens / 1000) * modelInfo.inputCostPer1k +
        (result.usage.completionTokens / 1000) * modelInfo.outputCostPer1k
      : 0;

    // Update run with result
    await db
      .prepare('UPDATE agent_runs SET output = ?, status = ?, tokens_used = ?, cost = ?, duration_ms = ?, completed_at = ? WHERE id = ? AND tenant_id = ?')
      .bind(JSON.stringify(result.output), 'completed', result.usage.totalTokens, cost, result.durationMs, new Date().toISOString(), runId, tenantId)
      .run();

    // Record usage
    await db
      .prepare('INSERT INTO usage_records (id, tenant_id, resource_type, resource_id, amount, metadata) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), tenantId, 'agent_run', runId, result.usage.totalTokens, JSON.stringify({ agent_id: agentId, model: selectedModel, cost }))
      .run();

    return c.json({
      run: {
        id: run.id,
        output: result.output,
        usage: result.usage,
        cost,
        durationMs: result.durationMs,
      },
    });
  } catch (error) {
    // Update run with error
    await db
      .prepare('UPDATE agent_runs SET status = ?, error_message = ?, completed_at = ? WHERE id = ? AND tenant_id = ?')
      .bind('failed', error instanceof Error ? error.message : 'Unknown error', new Date().toISOString(), runId, tenantId)
      .run();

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