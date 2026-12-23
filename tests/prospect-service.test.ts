import { test } from "node:test"
import assert from "node:assert/strict"
import { TenantStore } from "../src/backend/src/lib/d1.ts"
import { listProspects, pipelineSummary } from "../src/backend/src/services/prospect-service.ts"

class FakeD1 {
  statements: Array<{ sql: string; values: unknown[] }> = []
  rows: unknown[] = []
  prepare(sql: string) {
    const record = { sql, values: [] as unknown[] }
    this.statements.push(record)
    const statement: any = {
      bind(...values: unknown[]) {
        record.values = values
        return statement
      },
      async first() {
        return null
      },
      async all() {
        return { results: this_rows }
      },
      async run() {
        return { meta: { changes: 1 } }
      },
    }
    const this_rows = this.rows
    return statement
  }
  async batch() {
    return []
  }
}

test("listProspects binds tenant, status, limit and offset", async () => {
  const db = new FakeD1()
  await listProspects(new TenantStore(db, "webaura"), { status: "new", limit: 10, offset: 20 })
  const statement = db.statements[0]
  assert.match(statement.sql, /^SELECT \* FROM prospects WHERE tenant_id = \? AND status = \? AND 1 = 1 ORDER BY created_at DESC LIMIT \? OFFSET \?/)
  assert.deepEqual(statement.values, ["webaura", "new", 10, 20])
})

test("listProspects clamps limits and rejects unknown statuses", async () => {
  const db = new FakeD1()
  const store = new TenantStore(db, "webaura")
  await listProspects(store, { limit: 9999, offset: -5 })
  assert.deepEqual(db.statements[0].values, ["webaura", 100, 0])
  await assert.rejects(() => listProspects(store, { status: "hacked" }), /Invalid status/)
})

test("pipelineSummary reads tenant rows and computes the summary", async () => {
  const db = new FakeD1()
  db.rows = [
    { status: "qualified", estimated_value: 200 },
    { status: "new", estimated_value: 100 },
    { status: "customer", estimated_value: 50 },
  ]
  const summary = await pipelineSummary(new TenantStore(db, "webaura"))
  assert.equal(summary.qualified, 1)
  assert.equal(summary.customer, 1)
  assert.equal(summary.totalValue, 350)
  assert.equal(summary.qualifiedValue, 250)
  assert.deepEqual(db.statements[0].values, ["webaura"])
})
