import { Hono } from 'hono';
import { requireTenant } from '../lib/auth';
import type { AppEnv } from '../lib/types';

export const dashboardRoutes = new Hono<AppEnv>();
dashboardRoutes.use('*', requireTenant);

// Only numbers the database can back up. There is no billing data yet, so no revenue.
dashboardRoutes.get('/stats', async (c) => {
  const { store, id } = c.get('tenant');
  const groups = async (table: 'prospects' | 'content_items' | 'integrations' | 'operations') => {
    const { results } = await c.env.WEBAURA_DB.prepare(`SELECT status, COUNT(*) AS n FROM ${table} WHERE tenant_id = ? GROUP BY status`).bind(id).all<{ status: string; n: number }>();
    const counts: Record<string, number> = Object.fromEntries(results.map((row) => [row.status, row.n]));
    return { of: (status: string) => counts[status] ?? 0, total: results.reduce((sum, row) => sum + row.n, 0) };
  };
  const [prospects, content, integrations, operations, runs, tokens, costMicro, recent] = await Promise.all([
    groups('prospects'),
    groups('content_items'),
    groups('integrations'),
    groups('operations'),
    store.count('agent_runs'),
    store.sum('agent_runs', 'tokens_used'),
    store.sum('model_executions', 'cost_micro_usd'),
    store.select('operation_events', { limit: 8 }),
  ]);
  return c.json({
    prospects: { total: prospects.total, qualified: prospects.of('qualified'), customers: prospects.of('customer') },
    content: { total: content.total, published: content.of('published'), scheduled: content.of('scheduled'), draft: content.of('draft') },
    integrations: { connected: integrations.of('connected'), total: integrations.total },
    agents: { runs, tokens, cost: costMicro / 1_000_000 },
    operations: { needsReview: operations.of('NEEDS_REVIEW'), awaitingApproval: operations.of('VERIFIED'), confirmed: operations.of('CONFIRMED'), failed: operations.of('FAILED') },
    activity: recent.map((event) => ({ operation_id: event.operation_id, status: event.to_status, actor: event.actor_type, reason: event.reason, at: event.created_at })),
  });
});
