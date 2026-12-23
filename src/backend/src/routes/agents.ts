import { Hono } from 'hono';
import { z } from 'zod';
import { requireCapability, requireTenant, throttle } from '../lib/auth';
import type { Row } from '../lib/d1';
import { jsonObject, required } from '../lib/fields';
import { AppError, idempotencyKey, pagination, parseBody } from '../lib/http';
import type { AppEnv } from '../lib/types';
import { AGENTS, getAgent, type AgentDefinition } from '../services/agent-definitions';
import { startRun } from '../services/agent-runtime';
import { ModelRouter } from '../services/model-router';

export const agentRoutes = new Hono<AppEnv>();
agentRoutes.use('*', requireTenant);

const present = (agent: AgentDefinition) => ({
  id: agent.id,
  name: agent.name,
  description: agent.description,
  role: agent.role,
  instructions: agent.instructions,
  tools: agent.tools,
  // Declared above, but none can be called yet.
  tools_available: false,
  input_schema: agent.inputSchema,
  output_schema: agent.outputSchema,
  budget: agent.budget,
  permissions: agent.permissions,
  is_active: true,
});

export const presentRun = (run: Row) => {
  const agent = getAgent(run.agent_key);
  const { lease_expires_at: _lease, idempotency_key: _key, ...rest } = run;
  return {
    ...rest,
    agent_id: run.agent_key,
    tokens_used: run.tokens_used ?? 0,
    cost: run.cost ?? 0,
    duration_ms: run.duration_ms ?? 0,
    agent_definition: { name: agent?.name ?? 'Retired agent', role: agent?.role ?? '' },
  };
};

agentRoutes.get('/', (c) => c.json({ agents: AGENTS.map(present) }));

agentRoutes.get('/models', async (c) => {
  const router = new ModelRouter(c.env);
  const [models, providers] = await Promise.all([router.availableModels(), router.providerStatus()]);
  return c.json({
    models: models.map((spec) => ({
      id: spec.id,
      provider: spec.provider,
      name: spec.name,
      contextWindow: spec.contextWindow,
      // Upper bounds used for budgeting, not a price list.
      inputCostPer1k: spec.inputPrice / 1000,
      outputCostPer1k: spec.outputPrice / 1000,
      supportsTools: false,
      supportsVision: false,
    })),
    providers,
  });
});

agentRoutes.get('/runs', async (c) => {
  const runs = await c.get('tenant').store.select('agent_runs', pagination(c));
  return c.json({ runs: runs.map(presentRun) });
});

agentRoutes.get('/runs/:id', async (c) => {
  const run = await c.get('tenant').store.get('agent_runs', c.req.param('id'));
  if (!run) throw new AppError(404, 'Run not found');
  return c.json({ run: presentRun(run) });
});

agentRoutes.post('/run', requireCapability('agents.run'), async (c) => {
  const { store, id: tenantId } = c.get('tenant');
  const input = await parseBody(
    c,
    z.object({
      agent_id: required(64),
      input: jsonObject,
      options: z.object({ maxTokens: z.number().int().min(1).max(32_000).optional(), temperature: z.number().min(0).max(2).optional(), modelId: z.string().max(100).optional() }).strict().default({}),
    }),
  );
  await throttle(c.env.WEBAURA_DB, `agent-run:${tenantId}`, 60, 60);
  const { run, created } = await startRun(c.env, store, {
    agentId: input.agent_id,
    kind: 'agent',
    input: input.input,
    options: input.options,
    userId: c.get('user').id,
    idempotencyKey: idempotencyKey(c),
  });
  return c.json({ run: presentRun(run) }, created ? 202 : 200);
});

agentRoutes.get('/:id', (c) => {
  const agent = getAgent(c.req.param('id'));
  if (!agent) throw new AppError(404, 'Agent not found');
  return c.json({ agent: present(agent) });
});
