import { test } from "node:test"
import assert from "node:assert/strict"
import { TenantStore, assertIdentifier, assertTenantId } from "../src/backend/src/lib/d1.ts"

class FakeD1 {
  statements: Array<{ sql: string; values: unknown[] }> = []
  prepare(sql: string) {
    const record = { sql, values: [] as unknown[] }
    this.statements.push(record)
    const statement: any = {
      bind(...values: unknown[]) {
        record.values = values
        return statement
      },
      async first() {
        return { id: "row-1" }
      },
      async all() {
        return { results: [{ id: "row-1" }] }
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

test("tenant and identifier validation", () => {
  assert.equal(assertTenantId("webaura"), "webaura")
  assert.throws(() => assertTenantId(""))
  assert.throws(() => assertTenantId("Web Aura"))
  assert.throws(() => assertTenantId("a"))
  assert.equal(assertIdentifier("prospects"), "prospects")
  assert.throws(() => assertIdentifier("prospects; DROP TABLE users"))
  assert.throws(() => assertIdentifier("1bad"))
})

test("every read and write binds the tenant", async () => {
  const db = new FakeD1()
  const store = new TenantStore(db, "webaura")
  await store.select("prospects", "status = ?", ["new"])
  await store.selectOne("prospects", "id = ?", ["p1"])
  await store.insert("prospects", { name: "Acme", status: "new" })
  await store.update("prospects", "p1", { status: "contacted" })
  await store.remove("prospects", "p1")

  assert.equal(db.statements.length, 5)
  for (const statement of db.statements) {
    assert.ok(statement.values.includes("webaura"), statement.sql)
    assert.match(statement.sql, /tenant_id/)
  }
  assert.match(db.statements[0].sql, /^SELECT \* FROM prospects WHERE tenant_id = \? AND status = \?/)
  assert.match(db.statements[3].sql, /^UPDATE prospects SET status = \? WHERE id = \? AND tenant_id = \?/)
})

test("bad table names and empty writes are rejected before SQL runs", async () => {
  const db = new FakeD1()
  const store = new TenantStore(db, "webaura")
  await assert.rejects(() => store.select("users; DROP TABLE users"))
  await assert.rejects(() => store.insert("prospects", {}))
  assert.equal(await store.update("prospects", "p1", {}), false)
  assert.equal(db.statements.length, 0)
})

test("a write that changes no rows reports false", async () => {
  const db = new FakeD1()
  db.prepare = (sql: string) => ({
    bind: () => ({ run: async () => ({ meta: { changes: 0 } }) }),
  }) as any
  const store = new TenantStore(db, "webaura")
  assert.equal(await store.update("prospects", "missing", { status: "x" }), false)
  assert.equal(await store.remove("prospects", "missing"), false)
})
