import { SYSTEM } from './lib/audit';
import { TenantStore, now } from './lib/d1';
import type { Env, Job } from './lib/types';
import { processRun } from './services/agent-runtime';
import { getOperation, transition } from './services/operations';
import { applyWhatsAppEvent, executeOperation, verifyOperation } from './services/outreach';
import { enqueue } from './services/runs';

async function handle(env: Env, job: Job): Promise<void> {
  switch (job.type) {
    case 'agent.run':
      return processRun(env, job.tenantId, job.id);
    case 'operation.verify':
      return verifyOperation(env, job.tenantId, job.id);
    case 'operation.execute':
      return executeOperation(env, job.tenantId, job.id);
  }
}

export async function handleQueue(batch: MessageBatch<Job>, env: Env): Promise<void> {
  for (const message of batch.messages) {
    try {
      await handle(env, message.body);
      message.ack();
    } catch (error) {
      console.error(JSON.stringify({ event: 'job_failed', type: message.body?.type, id: message.body?.id, attempt: message.attempts, error: String(error) }));
      message.retry({ delaySeconds: Math.min(30 * 2 ** (message.attempts - 1), 900) });
    }
  }
}

// Rows are the source of truth and queue messages only a hint, so anything that
// stalls (lost message, crashed worker, exhausted retries) is found here.
export async function sweep(env: Env): Promise<void> {
  const db = env.WEBAURA_DB;
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  // These queries span tenants on purpose. They return ids only; all work happens
  // later through a store bound to that row's tenant.
  const find = async (sql: string, ...params: unknown[]) =>
    (await db.prepare(`${sql} LIMIT 100`).bind(...params).all<{ id: string; tenant_id: string }>()).results;

  const steps: Record<string, () => Promise<unknown>> = {
    runs: async () => {
      const rows = await find(
        "SELECT id, tenant_id FROM agent_runs WHERE agent_key IS NOT NULL AND ((status = 'pending' AND created_at < ?) OR (status = 'running' AND lease_expires_at < ?))",
        ago(5),
        now(),
      );
      for (const row of rows) await enqueue(env, { type: 'agent.run', tenantId: row.tenant_id, id: row.id });
    },
    verification: async () => {
      const rows = await find("SELECT id, tenant_id FROM operations WHERE status IN ('DRAFT','CHECKING') AND updated_at < ?", ago(6));
      for (const row of rows) await enqueue(env, { type: 'operation.verify', tenantId: row.tenant_id, id: row.id });
    },
    execution: async () => {
      const rows = await find("SELECT id, tenant_id FROM operations WHERE status = 'APPROVED' AND claimed_at IS NULL AND updated_at < ?", ago(5));
      for (const row of rows) await enqueue(env, { type: 'operation.execute', tenantId: row.tenant_id, id: row.id });
    },
    lostSends: async () => {
      const rows = await find("SELECT id, tenant_id FROM operations WHERE status = 'APPROVED' AND claimed_at < ?", ago(10));
      for (const row of rows) {
        const store = new TenantStore(db, row.tenant_id);
        const reason = 'Sending was interrupted. It may or may not have been sent; check WhatsApp before sending again.';
        const operation = await getOperation(store, row.id);
        await transition(store, operation, 'NEEDS_REVIEW', SYSTEM, reason, { error: reason }, { claimed_at: operation.claimed_at });
      }
    },
    webhooks: async () => {
      const rows = await find('SELECT id, tenant_id FROM webhook_events WHERE processed_at IS NULL AND created_at < ?', ago(2));
      for (const row of rows) {
        const store = new TenantStore(db, row.tenant_id);
        const event = await store.get('webhook_events', row.id);
        if (event) await applyWhatsAppEvent(env, store, event);
      }
    },
    // We never learned what these calls cost, so charge the most they could have.
    reservations: () =>
      db
        .prepare("UPDATE model_executions SET status = 'abandoned', cost_micro_usd = reserved_micro_usd, cost_source = 'worst_case', completed_at = ? WHERE status = 'reserved' AND created_at < ?")
        .bind(now(), ago(15))
        .run(),
    cleanup: () =>
      db.batch([
        db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now()),
        db.prepare('DELETE FROM auth_throttle WHERE window_ends_at < ?').bind(now()),
      ]),
  };
  for (const [name, step] of Object.entries(steps)) {
    try {
      await step();
    } catch (error) {
      console.error(JSON.stringify({ event: 'sweep_failed', step: name, error: String(error) }));
    }
  }
}
