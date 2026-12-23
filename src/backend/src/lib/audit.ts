import { now } from './d1';

export interface Actor {
  type: 'user' | 'agent' | 'system' | 'provider';
  id: string | null;
}

export const SYSTEM: Actor = { type: 'system', id: null };

export function auditStatement(
  db: D1Database,
  tenantId: string | null,
  actor: Actor,
  action: string,
  resource: { type: string; id?: string | null },
  details?: Record<string, unknown>,
): D1PreparedStatement {
  return db
    .prepare('INSERT INTO audit_logs (id, tenant_id, actor_type, actor_id, action, resource_type, resource_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), tenantId, actor.type, actor.id, action, resource.type, resource.id ?? null, details ? JSON.stringify(details) : null, now());
}

export async function audit(...args: Parameters<typeof auditStatement>): Promise<void> {
  await auditStatement(...args).run();
}
