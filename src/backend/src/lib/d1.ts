// Tenant-scoped D1 access. Structural types keep this usable in Workers and tests.
// Every query binds tenant_id; table and column names are validated because they
// cannot be parameterised.

export interface D1Result<T = unknown> {
  results?: T[]
  meta?: { changes?: number }
}

export interface D1Prepared {
  bind(...values: unknown[]): D1Prepared
  first<T = unknown>(): Promise<T | null>
  all<T = unknown>(): Promise<D1Result<T>>
  run(): Promise<D1Result>
}

export interface D1Like {
  prepare(sql: string): D1Prepared
  batch(statements: D1Prepared[]): Promise<D1Result[]>
}

export function assertTenantId(value: unknown): string {
  if (typeof value !== "string" || !/^[a-z0-9][a-z0-9-]{2,63}$/.test(value)) throw new Error("Invalid tenant")
  return value
}

export function assertIdentifier(value: unknown): string {
  if (typeof value !== "string" || !/^[a-z][a-z0-9_]{1,40}$/.test(value)) throw new Error("Invalid identifier")
  return value
}

export class TenantStore {
  private db: D1Like
  private tenantId: string

  constructor(db: D1Like, tenantId: string) {
    this.db = db
    this.tenantId = assertTenantId(tenantId)
  }

  async select<T>(table: string, where = "", params: unknown[] = []): Promise<T[]> {
    const sql = `SELECT * FROM ${assertIdentifier(table)} WHERE tenant_id = ?${where ? " AND " + where : ""}`
    const result = await this.db.prepare(sql).bind(this.tenantId, ...params).all<T>()
    return result.results || []
  }

  async selectOne<T>(table: string, where: string, params: unknown[] = []): Promise<T | null> {
    const sql = `SELECT * FROM ${assertIdentifier(table)} WHERE tenant_id = ? AND ${where} LIMIT 1`
    return this.db.prepare(sql).bind(this.tenantId, ...params).first<T>()
  }

  async insert(table: string, data: Record<string, unknown>): Promise<string> {
    const keys = Object.keys(data)
    if (!keys.length) throw new Error("No fields to insert")
    keys.forEach(assertIdentifier)
    const id = crypto.randomUUID()
    const columns = ["id", "tenant_id", ...keys]
    const sql = `INSERT INTO ${assertIdentifier(table)} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`
    await this.db.prepare(sql).bind(id, this.tenantId, ...keys.map(key => data[key])).run()
    return id
  }

  async update(table: string, id: string, data: Record<string, unknown>): Promise<boolean> {
    const keys = Object.keys(data)
    if (!keys.length) return false
    keys.forEach(assertIdentifier)
    const sql = `UPDATE ${assertIdentifier(table)} SET ${keys.map(key => `${key} = ?`).join(", ")} WHERE id = ? AND tenant_id = ?`
    const result = await this.db.prepare(sql).bind(...keys.map(key => data[key]), id, this.tenantId).run()
    return Boolean(result.meta?.changes)
  }

  async remove(table: string, id: string): Promise<boolean> {
    const sql = `DELETE FROM ${assertIdentifier(table)} WHERE id = ? AND tenant_id = ?`
    const result = await this.db.prepare(sql).bind(id, this.tenantId).run()
    return Boolean(result.meta?.changes)
  }
}
