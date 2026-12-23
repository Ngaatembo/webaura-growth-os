// The only way application code touches tenant data.
//
// Every statement binds tenant_id. Tables, columns and filters are structured
// values checked against the registry below: there is deliberately no way to pass
// raw SQL, because `tenant_id = ? AND a OR b` would escape the tenant.

interface TableSpec {
  columns: readonly string[];
  json?: readonly string[];
  // Never returned by reads unless asked for by name with `withSecrets`.
  secret?: readonly string[];
  noUpdatedAt?: boolean;
}

export const TENANT_TABLES = {
  memberships: { columns: ['user_id', 'role', 'status'] },
  business_profiles: {
    columns: ['name', 'description', 'industry', 'website', 'phone', 'address', 'logo_url', 'brand_voice', 'target_customers', 'marketing_goals'],
    json: ['target_customers', 'marketing_goals'],
  },
  integrations: { columns: ['provider', 'provider_type', 'name', 'status', 'config', 'last_sync_at'], json: ['config'] },
  connected_accounts: {
    columns: ['integration_id', 'provider', 'account_id', 'account_name', 'account_email', 'access_token', 'refresh_token', 'expires_at', 'scopes', 'metadata'],
    json: ['scopes', 'metadata'],
    secret: ['access_token', 'refresh_token'],
  },
  prospects: {
    columns: ['name', 'company', 'website', 'industry', 'source', 'status', 'lead_score', 'estimated_value', 'notes', 'metadata'],
    json: ['metadata'],
  },
  contacts: {
    columns: ['prospect_id', 'first_name', 'last_name', 'email', 'phone', 'position', 'notes', 'whatsapp_opt_in_at', 'whatsapp_opt_in_source', 'email_opt_in_at', 'email_opt_in_source', 'do_not_contact_at'],
  },
  conversations: { columns: ['prospect_id', 'contact_id', 'channel', 'subject', 'status'] },
  messages: {
    columns: ['conversation_id', 'type', 'direction', 'content', 'metadata', 'operation_id', 'provider_ref'],
    json: ['metadata'],
    noUpdatedAt: true,
  },
  content_campaigns: { columns: ['name', 'description', 'status', 'start_date', 'end_date', 'goals'], json: ['goals'] },
  content_items: {
    columns: ['campaign_id', 'title', 'content', 'content_type', 'platform', 'status', 'scheduled_at', 'published_at', 'engagement'],
    json: ['engagement'],
  },
  agent_runs: {
    columns: ['user_id', 'agent_key', 'kind', 'options', 'input', 'output', 'status', 'error_message', 'tokens_used', 'cost', 'duration_ms', 'completed_at', 'idempotency_key', 'attempts', 'lease_expires_at'],
    json: ['input', 'output', 'options'],
    noUpdatedAt: true,
  },
  model_executions: {
    columns: ['run_id', 'purpose', 'task_type', 'provider', 'model', 'period', 'status', 'reserved_micro_usd', 'cost_micro_usd', 'cost_source', 'prompt_tokens', 'completion_tokens', 'duration_ms', 'error', 'completed_at'],
    noUpdatedAt: true,
  },
  operations: {
    columns: [
      'type', 'status', 'payload', 'payload_hash', 'facts', 'prospect_id', 'contact_id', 'run_id', 'requested_by', 'creator_family',
      'idempotency_key', 'verification', 'checks_passed', 'approved_by', 'approved_at', 'approved_payload_hash', 'claimed_at',
      'provider_ref', 'provider_status', 'error', 'last_actor_type', 'last_actor_id', 'last_reason',
    ],
    json: ['payload', 'facts', 'verification'],
  },
  operation_events: {
    columns: ['operation_id', 'from_status', 'to_status', 'actor_type', 'actor_id', 'reason', 'payload_hash'],
    noUpdatedAt: true,
  },
  webhook_events: {
    columns: ['provider', 'event_key', 'provider_ref', 'kind', 'payload', 'processed_at'],
    json: ['payload'],
    noUpdatedAt: true,
  },
  audit_logs: { columns: ['actor_type', 'actor_id', 'action', 'resource_type', 'resource_id', 'details'], json: ['details'], noUpdatedAt: true },
} as const satisfies Record<string, TableSpec>;

export type TenantTable = keyof typeof TENANT_TABLES;

type Scalar = string | number | null;
type Condition = Scalar | { op: '>=' | '<=' | '<' | '>' | '!=' | 'contains'; value: string | number } | { op: 'in'; value: readonly (string | number)[] } | { op: 'not null' };
export type Where = Record<string, Condition | undefined>;
export type Row = Record<string, any>;

export interface SelectOptions {
  where?: Where;
  // Matches when any of these columns contains the text.
  search?: { columns: string[]; text: string };
  orderBy?: string;
  direction?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
  withSecrets?: boolean;
}

export const now = () => new Date().toISOString();

export function assertTenantId(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9-]{2,63}$/.test(value)) throw new Error('Invalid tenant');
  return value;
}

const BUILTIN = ['id', 'tenant_id', 'created_at'];

export class TenantStore {
  readonly tenantId: string;

  constructor(
    private readonly db: D1Database,
    tenantId: string,
  ) {
    this.tenantId = assertTenantId(tenantId);
  }

  private spec(table: string): TableSpec {
    if (!Object.hasOwn(TENANT_TABLES, table)) throw new Error(`Unknown tenant table: ${table}`);
    return TENANT_TABLES[table as TenantTable];
  }

  private column(spec: TableSpec, name: string): string {
    if (BUILTIN.includes(name) || spec.columns.includes(name) || (name === 'updated_at' && !spec.noUpdatedAt)) return name;
    throw new Error(`Unknown column: ${name}`);
  }

  private filter(spec: TableSpec, options: Pick<SelectOptions, 'where' | 'search'>): { sql: string; params: unknown[] } {
    const clauses = ['tenant_id = ?'];
    const params: unknown[] = [this.tenantId];
    const contains = (column: string, text: string) => {
      params.push(`%${text.replace(/[\\%_]/g, '\\$&')}%`);
      return `${this.column(spec, column)} LIKE ? ESCAPE '\\'`;
    };
    for (const [name, condition] of Object.entries(options.where ?? {})) {
      if (condition === undefined) continue;
      if (name === 'tenant_id') throw new Error('tenant_id cannot be filtered');
      const column = this.column(spec, name);
      if (condition === null) clauses.push(`${column} IS NULL`);
      else if (typeof condition !== 'object') {
        clauses.push(`${column} = ?`);
        params.push(condition);
      } else if (condition.op === 'not null') clauses.push(`${column} IS NOT NULL`);
      else if (condition.op === 'in') {
        clauses.push(condition.value.length ? `${column} IN (${condition.value.map(() => '?').join(', ')})` : '0');
        params.push(...condition.value);
      } else if (condition.op === 'contains') clauses.push(contains(name, String(condition.value)));
      else if (['>=', '<=', '<', '>', '!='].includes(condition.op)) {
        clauses.push(`${column} ${condition.op} ?`);
        params.push(condition.value);
      } else throw new Error('Unknown operator');
    }
    if (options.search?.text) {
      const { columns, text } = options.search;
      clauses.push(`(${columns.map((column) => contains(column, text)).join(' OR ')})`);
    }
    return { sql: clauses.join(' AND '), params };
  }

  private decode(spec: TableSpec, row: Row, withSecrets = false): Row {
    const result: Row = { ...row };
    for (const column of spec.json ?? []) {
      if (typeof result[column] !== 'string') continue;
      try {
        result[column] = JSON.parse(result[column]);
      } catch {
        // Leave malformed legacy text as it is rather than failing the whole read.
      }
    }
    if (!withSecrets) for (const column of spec.secret ?? []) delete result[column];
    return result;
  }

  private encode(spec: TableSpec, data: Row): [string, unknown][] {
    return Object.entries(data)
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => {
        if (!spec.columns.includes(name)) throw new Error(`Column is not writable: ${name}`);
        if (spec.json?.includes(name) && value !== null) return [name, JSON.stringify(value)];
        if (value !== null && typeof value === 'object') throw new Error(`Column does not take an object: ${name}`);
        return [name, value];
      });
  }

  async select<T extends Row = Row>(table: TenantTable, options: SelectOptions = {}): Promise<T[]> {
    const spec = this.spec(table);
    const { sql, params } = this.filter(spec, options);
    const order = `${this.column(spec, options.orderBy ?? 'created_at')} ${options.direction === 'asc' ? 'ASC' : 'DESC'}, id`;
    const limit = Math.min(Math.max(Math.trunc(options.limit ?? 100), 1), 1000);
    const { results } = await this.db
      .prepare(`SELECT * FROM ${table} WHERE ${sql} ORDER BY ${order} LIMIT ? OFFSET ?`)
      .bind(...params, limit, Math.max(Math.trunc(options.offset ?? 0), 0))
      .all<Row>();
    return results.map((row) => this.decode(spec, row, options.withSecrets) as T);
  }

  async selectOne<T extends Row = Row>(table: TenantTable, where: Where, withSecrets = false): Promise<T | null> {
    const [row] = await this.select<T>(table, { where, limit: 1, withSecrets });
    return row ?? null;
  }

  get<T extends Row = Row>(table: TenantTable, id: string): Promise<T | null> {
    return this.selectOne<T>(table, { id });
  }

  async count(table: TenantTable, where: Where = {}): Promise<number> {
    const { sql, params } = this.filter(this.spec(table), { where });
    return (await this.db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${sql}`).bind(...params).first<number>('n')) ?? 0;
  }

  async sum(table: TenantTable, column: string, where: Where = {}): Promise<number> {
    const spec = this.spec(table);
    const { sql, params } = this.filter(spec, { where });
    const name = this.column(spec, column);
    return (await this.db.prepare(`SELECT COALESCE(SUM(${name}), 0) AS n FROM ${table} WHERE ${sql}`).bind(...params).first<number>('n')) ?? 0;
  }

  insertStatement(table: TenantTable, data: Row, id: string = crypto.randomUUID()): D1PreparedStatement {
    const spec = this.spec(table);
    const time = now();
    const entries: [string, unknown][] = [['id', id], ['tenant_id', this.tenantId], ...this.encode(spec, data), ['created_at', time]];
    if (!spec.noUpdatedAt) entries.push(['updated_at', time]);
    return this.db
      .prepare(`INSERT INTO ${table} (${entries.map(([name]) => name).join(', ')}) VALUES (${entries.map(() => '?').join(', ')})`)
      .bind(...entries.map(([, value]) => value));
  }

  async insert(table: TenantTable, data: Row, id: string = crypto.randomUUID()): Promise<string> {
    await this.insertStatement(table, data, id).run();
    return id;
  }

  // `expect` adds conditions the row must still meet: compare-and-swap.
  updateStatement(table: TenantTable, id: string, data: Row, expect: Where = {}): D1PreparedStatement {
    const spec = this.spec(table);
    const entries = this.encode(spec, data);
    if (!entries.length) throw new Error('No fields to update');
    if (!spec.noUpdatedAt) entries.push(['updated_at', now()]);
    const { sql, params } = this.filter(spec, { where: { ...expect, id } });
    return this.db
      .prepare(`UPDATE ${table} SET ${entries.map(([name]) => `${name} = ?`).join(', ')} WHERE ${sql}`)
      .bind(...entries.map(([, value]) => value), ...params);
  }

  async update(table: TenantTable, id: string, data: Row, expect: Where = {}): Promise<boolean> {
    if (!Object.values(data).some((value) => value !== undefined)) return (await this.get(table, id)) !== null;
    const result = await this.updateStatement(table, id, data, expect).run();
    return result.meta.changes > 0;
  }

  async remove(table: TenantTable, id: string): Promise<boolean> {
    this.spec(table);
    const result = await this.db.prepare(`DELETE FROM ${table} WHERE id = ? AND tenant_id = ?`).bind(id, this.tenantId).run();
    return result.meta.changes > 0;
  }

  batch(statements: D1PreparedStatement[]): Promise<D1Result[]> {
    return this.db.batch(statements);
  }
}

// D1 reports trigger aborts and constraint failures only as text.
export function dbErrorIncludes(error: unknown, code: string): boolean {
  return error instanceof Error && error.message.includes(code);
}
