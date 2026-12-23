import type { Row, TenantStore } from '../lib/d1';
import type { Env, Job } from '../lib/types';

// The row is the source of truth. If the queue is down the sweeper re-enqueues it,
// so failing the request here would only invite a duplicate.
export async function enqueue(env: Env, job: Job): Promise<void> {
  try {
    await env.JOBS.send(job);
  } catch (error) {
    console.error(JSON.stringify({ event: 'enqueue_failed', type: job.type, id: job.id, error: String(error) }));
  }
}

// Only the attempt that holds the lease may write the result.
export async function finish(store: TenantStore, run: Row, result: Row): Promise<boolean> {
  return store.update('agent_runs', run.id, result, { attempts: run.attempts, status: run.status });
}
