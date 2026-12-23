import { assert, test } from "vitest"
import { summarizeProspects } from "../src/lib/pipeline"

test("empty pipeline is all zeros", () => {
  assert.deepStrictEqual(summarizeProspects([]), {
    new: 0, contacted: 0, qualified: 0, not_interested: 0, customer: 0, other: 0, totalValue: 0, qualifiedValue: 0,
  })
})

test("known statuses count, unknown statuses go to other", () => {
  const summary = summarizeProspects([
    { status: "new" }, { status: "contacted" }, { status: "qualified" },
    { status: "not_interested" }, { status: "customer" }, { status: "weird" }, { status: null },
  ])
  assert.strictEqual(summary.new, 2)
  assert.strictEqual(summary.contacted, 1)
  assert.strictEqual(summary.qualified, 1)
  assert.strictEqual(summary.not_interested, 1)
  assert.strictEqual(summary.customer, 1)
  assert.strictEqual(summary.other, 1)
})

test("only qualified and customer value counts as qualified value", () => {
  const summary = summarizeProspects([
    { status: "new", estimated_value: 100 },
    { status: "qualified", estimated_value: 200 },
    { status: "customer", estimated_value: 300 },
    { status: "not_interested", estimated_value: 400 },
  ])
  assert.strictEqual(summary.totalValue, 1000)
  assert.strictEqual(summary.qualifiedValue, 500)
})

test("bad values are ignored and money rounds to cents", () => {
  const summary = summarizeProspects([
    { status: "qualified", estimated_value: 0.1 },
    { status: "qualified", estimated_value: 0.2 },
    { status: "new", estimated_value: -50 },
    { status: "new", estimated_value: Number.NaN },
    { status: "new", estimated_value: null },
  ])
  assert.strictEqual(summary.totalValue, 0.3)
  assert.strictEqual(summary.qualifiedValue, 0.3)
})
