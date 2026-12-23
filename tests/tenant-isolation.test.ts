import { test } from "node:test"
import assert from "node:assert/strict"
import { TenantStore } from "../src/backend/src/lib/d1.ts"

// In-memory D1 stand-in. It applies the one rule that matters here: rows are
// returned only for the tenant bound to the statement.
class ScopedD1 {
  private tables: Record<string, Array<Record<string, unknown>>>
  lastSql = ""
  lastValues: unknown[] = []

  constructor(tables: Record<string, Array<Record<string, unknown>>>) {
    this.tables = tables
  }

  prepare(sql: string) {
    this.lastSql = sql
    const self = this
    const statement: any = {
      bind(...values: unknown[]) {
        self.lastValues = values
        return statement
      },
      async all() {
        const table = sql.match(/FROM\s+([a-z_]+)/i)?.[1] || ""
        const tenant = String(self.lastValues[0] || "")
        return { results: (self.tables[table] || []).filter(row => row.tenant_id === tenant) }
      },
      async first() {
        return null
      },
      async run() {
        return { meta: { changes: 1 } }
      },
    }
    return statement
  }

  async batch() {
    return []
  }
}

const data = {
  prospects: [
    { tenant_id: "tenant-a", id: "p1", name: "A prospect", status: "new" },
    { tenant_id: "tenant-b", id: "p2", name: "B prospect", status: "new" },
  ],
}

test("one tenant cannot read another tenant's rows", async () => {
  const db = new ScopedD1(data)
  const a = await new TenantStore(db as never, "tenant-a").select<{ id: string }>("prospects")
  const b = await new TenantStore(db as never, "tenant-b").select<{ id: string }>("prospects")
  assert.deepEqual(a.map(row => row.id), ["p1"])
  assert.deepEqual(b.map(row => row.id), ["p2"])
})

test("updates and deletes always bind the tenant in the SQL", async () => {
  const db = new ScopedD1(data)
  const store = new TenantStore(db as never, "tenant-a")
  await store.update("prospects", "p2", { status: "contacted" })
  assert.match(db.lastSql, /^UPDATE prospects SET status = \? WHERE id = \? AND tenant_id = \?/)
  assert.deepEqual(db.lastValues, ["contacted", "p2", "tenant-a"])
  await store.remove("prospects", "p2")
  assert.match(db.lastSql, /^DELETE FROM prospects WHERE id = \? AND tenant_id = \?/)
  assert.deepEqual(db.lastValues, ["p2", "tenant-a"])
})

test("an invalid tenant is rejected before any query runs", () => {
  const db = new ScopedD1(data)
  assert.throws(() => new TenantStore(db as never, "Tenant B"))
  assert.throws(() => new TenantStore(db as never, ""))
  assert.equal(db.lastSql, "")
})
