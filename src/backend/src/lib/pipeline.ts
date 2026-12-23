// Pure sales-pipeline arithmetic. Deterministic code - a model never does these sums.

export interface ProspectRow {
  status?: string | null
  lead_score?: number | null
  estimated_value?: number | null
}

export interface PipelineSummary {
  new: number
  contacted: number
  qualified: number
  not_interested: number
  customer: number
  other: number
  totalValue: number
  qualifiedValue: number
}

const KNOWN = ["new", "contacted", "qualified", "not_interested", "customer"]

export function summarizeProspects(rows: ProspectRow[]): PipelineSummary {
  const counts: Record<string, number> = { new: 0, contacted: 0, qualified: 0, not_interested: 0, customer: 0, other: 0 }
  let totalValue = 0
  let qualifiedValue = 0
  for (const row of rows) {
    const status = typeof row.status === "string" ? row.status : "new"
    if (KNOWN.includes(status)) counts[status] += 1
    else counts.other += 1
    const value = Number(row.estimated_value || 0)
    if (!Number.isFinite(value) || value <= 0) continue
    totalValue += value
    if (status === "qualified" || status === "customer") qualifiedValue += value
  }
  return {
    new: counts.new,
    contacted: counts.contacted,
    qualified: counts.qualified,
    not_interested: counts.not_interested,
    customer: counts.customer,
    other: counts.other,
    totalValue: Math.round(totalValue * 100) / 100,
    qualifiedValue: Math.round(qualifiedValue * 100) / 100,
  }
}
