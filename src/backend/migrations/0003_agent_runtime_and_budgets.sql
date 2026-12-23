-- Agent runs, provider health, and AI spend limits enforced inside the database.

ALTER TABLE agent_runs ADD COLUMN agent_key TEXT;
ALTER TABLE agent_runs ADD COLUMN kind TEXT NOT NULL DEFAULT 'agent';
ALTER TABLE agent_runs ADD COLUMN options TEXT;
ALTER TABLE agent_runs ADD COLUMN idempotency_key TEXT;
ALTER TABLE agent_runs ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agent_runs ADD COLUMN lease_expires_at TEXT;
CREATE UNIQUE INDEX idx_agent_runs_idempotency ON agent_runs(tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX idx_agent_runs_tenant_created ON agent_runs(tenant_id, created_at);
CREATE INDEX idx_agent_runs_status ON agent_runs(status, created_at);

-- Shared by all isolates, so one bad provider is skipped everywhere.
CREATE TABLE provider_health (
  provider TEXT PRIMARY KEY,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  open_until TEXT,
  last_error TEXT,
  updated_at TEXT NOT NULL
);

-- One row per scope per calendar month. scope = 'system' or 'tenant:<id>'.
CREATE TABLE budget_periods (
  scope TEXT NOT NULL,
  period TEXT NOT NULL,
  limit_micro_usd INTEGER NOT NULL CHECK (limit_micro_usd >= 0),
  spent_micro_usd INTEGER NOT NULL DEFAULT 0 CHECK (spent_micro_usd >= 0),
  reserved_micro_usd INTEGER NOT NULL DEFAULT 0 CHECK (reserved_micro_usd >= 0),
  PRIMARY KEY (scope, period)
);

-- One row per provider call attempt. Inserting it reserves the worst-case cost;
-- moving it out of 'reserved' settles the real cost. Triggers keep budget_periods in step.
CREATE TABLE model_executions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  run_id TEXT REFERENCES agent_runs(id) ON DELETE SET NULL,
  purpose TEXT NOT NULL,
  task_type TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  period TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','succeeded','failed','timeout','abandoned')),
  reserved_micro_usd INTEGER NOT NULL CHECK (reserved_micro_usd >= 0),
  cost_micro_usd INTEGER NOT NULL DEFAULT 0 CHECK (cost_micro_usd >= 0),
  cost_source TEXT CHECK (cost_source IN ('provider','catalog','worst_case','none')),
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER,
  error TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX idx_model_exec_tenant ON model_executions(tenant_id, created_at);
CREATE INDEX idx_model_exec_run ON model_executions(run_id);
CREATE INDEX idx_model_exec_reserved ON model_executions(created_at) WHERE status = 'reserved';

CREATE TRIGGER trg_model_exec_reserve_check
BEFORE INSERT ON model_executions
BEGIN
  SELECT RAISE(ABORT, 'EXECUTION_MUST_START_RESERVED') WHERE NEW.status <> 'reserved';
  SELECT RAISE(ABORT, 'BUDGET_NOT_INITIALISED') WHERE (
    SELECT COUNT(*) FROM budget_periods
    WHERE period = NEW.period AND scope IN ('system', 'tenant:' || NEW.tenant_id)
  ) <> 2;
  SELECT RAISE(ABORT, 'SYSTEM_BUDGET_EXCEEDED') WHERE EXISTS (
    SELECT 1 FROM budget_periods WHERE period = NEW.period AND scope = 'system'
    AND spent_micro_usd + reserved_micro_usd + NEW.reserved_micro_usd > limit_micro_usd
  );
  SELECT RAISE(ABORT, 'TENANT_BUDGET_EXCEEDED') WHERE EXISTS (
    SELECT 1 FROM budget_periods WHERE period = NEW.period AND scope = 'tenant:' || NEW.tenant_id
    AND spent_micro_usd + reserved_micro_usd + NEW.reserved_micro_usd > limit_micro_usd
  );
END;

CREATE TRIGGER trg_model_exec_reserve
AFTER INSERT ON model_executions
BEGIN
  UPDATE budget_periods SET reserved_micro_usd = reserved_micro_usd + NEW.reserved_micro_usd
  WHERE period = NEW.period AND scope IN ('system', 'tenant:' || NEW.tenant_id);
END;

CREATE TRIGGER trg_model_exec_settle_once
BEFORE UPDATE ON model_executions
WHEN OLD.status <> 'reserved' AND (NEW.status <> OLD.status OR NEW.cost_micro_usd <> OLD.cost_micro_usd)
BEGIN
  SELECT RAISE(ABORT, 'EXECUTION_ALREADY_SETTLED');
END;

CREATE TRIGGER trg_model_exec_settle
AFTER UPDATE OF status ON model_executions
WHEN OLD.status = 'reserved' AND NEW.status <> 'reserved'
BEGIN
  UPDATE budget_periods
  SET reserved_micro_usd = reserved_micro_usd - OLD.reserved_micro_usd,
      spent_micro_usd = spent_micro_usd + NEW.cost_micro_usd
  WHERE period = OLD.period AND scope IN ('system', 'tenant:' || OLD.tenant_id);
END;

CREATE TRIGGER trg_model_executions_run_id_ins
BEFORE INSERT ON model_executions
WHEN NEW.run_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM agent_runs WHERE id = NEW.run_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

CREATE TRIGGER trg_model_executions_run_id_upd
BEFORE UPDATE OF run_id ON model_executions
WHEN NEW.run_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM agent_runs WHERE id = NEW.run_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

CREATE TRIGGER trg_model_executions_tenant_immutable
BEFORE UPDATE OF tenant_id ON model_executions
WHEN NEW.tenant_id IS NOT OLD.tenant_id
BEGIN
  SELECT RAISE(ABORT, 'TENANT_IMMUTABLE');
END;

