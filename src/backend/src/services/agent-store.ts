import type { Row, SelectOptions, TenantStore, TenantTable } from '../lib/d1';
import { AppError } from '../lib/http';
import type { AgentDefinition } from './agent-definitions';

// Never readable by an agent through a wildcard: these hold credentials,
// permissions, or the audit trail.
const SENSITIVE: readonly TenantTable[] = ['connected_accounts', 'integrations', 'memberships', 'audit_logs', 'operation_events', 'webhook_events'];

// What an agent run gets instead of the TenantStore: read-only, limited to one
// tenant and to the tables its definition declares.
export class AgentStore {
  constructor(
    private readonly store: TenantStore,
    private readonly agent: AgentDefinition,
  ) {}

  private check(table: TenantTable): void {
    const { canRead } = this.agent.permissions;
    if (canRead.includes(table) || (canRead.includes('*') && !SENSITIVE.includes(table))) return;
    throw new AppError(403, `${this.agent.name} may not read ${table}`, 'AGENT_FORBIDDEN');
  }

  async select(table: TenantTable, options: Omit<SelectOptions, 'withSecrets'> = {}): Promise<Row[]> {
    this.check(table);
    return this.store.select(table, { ...options, withSecrets: false });
  }

  async get(table: TenantTable, id: string): Promise<Row | null> {
    this.check(table);
    return this.store.get(table, id);
  }
}

export function assertAgentMayPropose(agent: AgentDefinition, integration: string): void {
  const { canAccessIntegrations } = agent.permissions;
  if (canAccessIntegrations.includes(integration) || canAccessIntegrations.includes('*')) return;
  throw new AppError(403, `${agent.name} may not use ${integration}`, 'AGENT_FORBIDDEN');
}
