-- Every external action is an operation. The state machine, approval binding and
-- audit trail are enforced here so that no code path can skip them.

CREATE TABLE operations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','CHECKING','VERIFIED','APPROVED','EXECUTED','CONFIRMED','REJECTED','NEEDS_REVIEW','FAILED')),
  payload TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  facts TEXT NOT NULL DEFAULT '{}',
  prospect_id TEXT REFERENCES prospects(id) ON DELETE SET NULL,
  contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
  run_id TEXT REFERENCES agent_runs(id) ON DELETE SET NULL,
  requested_by TEXT,
  creator_family TEXT,
  idempotency_key TEXT NOT NULL,
  verification TEXT,
  checks_passed INTEGER NOT NULL DEFAULT 0,
  approved_by TEXT,
  approved_at TEXT,
  approved_payload_hash TEXT,
  claimed_at TEXT,
  provider_ref TEXT,
  provider_status TEXT,
  error TEXT,
  last_actor_type TEXT NOT NULL CHECK (last_actor_type IN ('user','agent','system','provider')),
  last_actor_id TEXT,
  last_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, idempotency_key)
);
CREATE INDEX idx_operations_tenant_status ON operations(tenant_id, status, created_at);
CREATE INDEX idx_operations_contact ON operations(tenant_id, contact_id);
CREATE INDEX idx_operations_status ON operations(status, updated_at);
CREATE UNIQUE INDEX idx_operations_provider_ref ON operations(provider_ref) WHERE provider_ref IS NOT NULL;

CREATE TABLE operation_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_type TEXT NOT NULL,
  actor_id TEXT,
  reason TEXT,
  payload_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_operation_events_op ON operation_events(tenant_id, operation_id, id);

CREATE TRIGGER trg_operations_start_draft
BEFORE INSERT ON operations
WHEN NEW.status <> 'DRAFT'
BEGIN
  SELECT RAISE(ABORT, 'OPERATION_MUST_START_DRAFT');
END;

CREATE TRIGGER trg_operations_created
AFTER INSERT ON operations
BEGIN
  INSERT INTO operation_events (tenant_id, operation_id, from_status, to_status, actor_type, actor_id, reason, payload_hash, created_at)
  VALUES (NEW.tenant_id, NEW.id, NULL, NEW.status, NEW.last_actor_type, NEW.last_actor_id, NEW.last_reason, NEW.payload_hash, NEW.created_at);
END;

CREATE TRIGGER trg_operations_transition
BEFORE UPDATE OF status ON operations
WHEN NEW.status <> OLD.status
BEGIN
  SELECT RAISE(ABORT, 'ILLEGAL_TRANSITION') WHERE OLD.status || '>' || NEW.status NOT IN (
    'DRAFT>CHECKING', 'DRAFT>REJECTED',
    'CHECKING>VERIFIED', 'CHECKING>NEEDS_REVIEW', 'CHECKING>REJECTED', 'CHECKING>FAILED',
    'NEEDS_REVIEW>DRAFT', 'NEEDS_REVIEW>VERIFIED', 'NEEDS_REVIEW>REJECTED', 'NEEDS_REVIEW>EXECUTED',
    'VERIFIED>APPROVED', 'VERIFIED>REJECTED', 'VERIFIED>DRAFT',
    'APPROVED>EXECUTED', 'APPROVED>FAILED', 'APPROVED>REJECTED', 'APPROVED>NEEDS_REVIEW',
    'EXECUTED>CONFIRMED', 'EXECUTED>FAILED',
    'FAILED>DRAFT'
  );
  SELECT RAISE(ABORT, 'VERIFIED_REQUIRES_PASSED_CHECKS') WHERE NEW.status = 'VERIFIED' AND NEW.checks_passed <> 1;
  SELECT RAISE(ABORT, 'APPROVAL_REQUIRES_USER') WHERE NEW.status = 'APPROVED'
    AND (NEW.approved_by IS NULL OR NEW.last_actor_type <> 'user' OR NEW.approved_payload_hash IS NOT NEW.payload_hash);
  SELECT RAISE(ABORT, 'EXECUTED_REQUIRES_PROVIDER_REF') WHERE NEW.status = 'EXECUTED' AND NEW.provider_ref IS NULL;
  SELECT RAISE(ABORT, 'CONFIRMATION_REQUIRES_PROVIDER') WHERE NEW.status = 'CONFIRMED' AND NEW.last_actor_type <> 'provider';
END;

CREATE TRIGGER trg_operations_payload_locked
BEFORE UPDATE ON operations
WHEN (NEW.payload <> OLD.payload OR NEW.payload_hash <> OLD.payload_hash) AND NEW.status <> 'DRAFT'
BEGIN
  SELECT RAISE(ABORT, 'PAYLOAD_LOCKED');
END;

CREATE TRIGGER trg_operations_log
AFTER UPDATE OF status ON operations
WHEN NEW.status <> OLD.status
BEGIN
  INSERT INTO operation_events (tenant_id, operation_id, from_status, to_status, actor_type, actor_id, reason, payload_hash, created_at)
  VALUES (NEW.tenant_id, NEW.id, OLD.status, NEW.status, NEW.last_actor_type, NEW.last_actor_id, NEW.last_reason, NEW.payload_hash, NEW.updated_at);
END;

CREATE TRIGGER trg_operation_events_no_update
BEFORE UPDATE ON operation_events
BEGIN
  SELECT RAISE(ABORT, 'APPEND_ONLY');
END;

CREATE TRIGGER trg_operation_events_no_delete
BEFORE DELETE ON operation_events
BEGIN
  SELECT RAISE(ABORT, 'APPEND_ONLY');
END;

CREATE TRIGGER trg_operations_prospect_id_ins
BEFORE INSERT ON operations
WHEN NEW.prospect_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM prospects WHERE id = NEW.prospect_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

CREATE TRIGGER trg_operations_prospect_id_upd
BEFORE UPDATE OF prospect_id ON operations
WHEN NEW.prospect_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM prospects WHERE id = NEW.prospect_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

CREATE TRIGGER trg_operations_contact_id_ins
BEFORE INSERT ON operations
WHEN NEW.contact_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM contacts WHERE id = NEW.contact_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

CREATE TRIGGER trg_operations_contact_id_upd
BEFORE UPDATE OF contact_id ON operations
WHEN NEW.contact_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM contacts WHERE id = NEW.contact_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

CREATE TRIGGER trg_operations_run_id_ins
BEFORE INSERT ON operations
WHEN NEW.run_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM agent_runs WHERE id = NEW.run_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

CREATE TRIGGER trg_operations_run_id_upd
BEFORE UPDATE OF run_id ON operations
WHEN NEW.run_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM agent_runs WHERE id = NEW.run_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

CREATE TRIGGER trg_operations_tenant_immutable
BEFORE UPDATE OF tenant_id ON operations
WHEN NEW.tenant_id IS NOT OLD.tenant_id
BEGIN
  SELECT RAISE(ABORT, 'TENANT_IMMUTABLE');
END;

