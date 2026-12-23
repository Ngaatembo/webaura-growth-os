// Prospect queries on D1. No Supabase, no HTTP - easy to test and reuse from routes.
import { TenantStore } from "../lib/d1.ts"
import { summarizeProspects, type PipelineSummary } from "../lib/pipeline.ts"

export interface ProspectListOptions {
  status?: string
  limit?: number
  offset?: number
}

const STATUSES = ["new", "contacted", "qualified", "not_interested", "customer"]

export async function listProspects(store: TenantStore, options: ProspectListOptions = {}) {
  const limit = Math.min(Math.max(Number(options.limit) || 50, 1), 100)
  const offset = Math.max(Number(options.offset) || 0, 0)
  if (options.status && !STATUSES.includes(options.status)) throw new Error("Invalid status")
  // TenantStore always prefixes: WHERE tenant_id = ? AND ...
  const where = (options.status ? "status = ? AND " : "") + "1 = 1 ORDER BY created_at DESC LIMIT ? OFFSET ?"
  const params: unknown[] = [...(options.status ? [options.status] : []), limit, offset]
  return store.select<Record<string, unknown>>("prospects", where, params)
}

export async function pipelineSummary(store: TenantStore): Promise<PipelineSummary> {
  const rows = await store.select<{ status: string; estimated_value: number | null }>("prospects")
  return summarizeProspects(rows)
}
