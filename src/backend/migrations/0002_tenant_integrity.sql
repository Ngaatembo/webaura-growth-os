-- Identity hardening and database-enforced tenant isolation.
-- Additive only: rebuilding a parent table in SQLite would fire ON DELETE CASCADE on live rows.

ALTER TABLE tenants ADD COLUMN logo_url TEXT;
ALTER TABLE tenants ADD COLUMN ai_monthly_budget_micro_usd INTEGER CHECK (ai_monthly_budget_micro_usd >= 0);
ALTER TABLE users ADD COLUMN is_platform_admin INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX idx_users_email_lower ON users(lower(email));
CREATE UNIQUE INDEX idx_business_profiles_tenant ON business_profiles(tenant_id);

-- Revocable login sessions. A JWT is only valid while its session row is.
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expiry ON sessions(expires_at);

-- Fixed-window counters for login and registration throttling. Keys are hashed.
CREATE TABLE auth_throttle (
  key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  window_ends_at TEXT NOT NULL
);

-- Append-only. No foreign keys on purpose: the trail must outlive what it describes.
CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('user','agent','system','provider')),
  actor_id TEXT,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  details TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_audit_tenant_created ON audit_logs(tenant_id, created_at);

CREATE TRIGGER trg_audit_logs_no_update
BEFORE UPDATE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'APPEND_ONLY');
END;

CREATE TRIGGER trg_audit_logs_no_delete
BEFORE DELETE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'APPEND_ONLY');
END;

-- A row may only reference rows of its own tenant, whatever the application does.
CREATE TRIGGER trg_contacts_prospect_id_ins
BEFORE INSERT ON contacts
WHEN NEW.prospect_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM prospects WHERE id = NEW.prospect_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

CREATE TRIGGER trg_contacts_prospect_id_upd
BEFORE UPDATE OF prospect_id ON contacts
WHEN NEW.prospect_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM prospects WHERE id = NEW.prospect_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

CREATE TRIGGER trg_conversations_prospect_id_ins
BEFORE INSERT ON conversations
WHEN NEW.prospect_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM prospects WHERE id = NEW.prospect_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

CREATE TRIGGER trg_conversations_prospect_id_upd
BEFORE UPDATE OF prospect_id ON conversations
WHEN NEW.prospect_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM prospects WHERE id = NEW.prospect_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

CREATE TRIGGER trg_conversations_contact_id_ins
BEFORE INSERT ON conversations
WHEN NEW.contact_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM contacts WHERE id = NEW.contact_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

CREATE TRIGGER trg_conversations_contact_id_upd
BEFORE UPDATE OF contact_id ON conversations
WHEN NEW.contact_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM contacts WHERE id = NEW.contact_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

CREATE TRIGGER trg_messages_conversation_id_ins
BEFORE INSERT ON messages
WHEN NEW.conversation_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM conversations WHERE id = NEW.conversation_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

CREATE TRIGGER trg_messages_conversation_id_upd
BEFORE UPDATE OF conversation_id ON messages
WHEN NEW.conversation_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM conversations WHERE id = NEW.conversation_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

CREATE TRIGGER trg_content_items_campaign_id_ins
BEFORE INSERT ON content_items
WHEN NEW.campaign_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM content_campaigns WHERE id = NEW.campaign_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

CREATE TRIGGER trg_content_items_campaign_id_upd
BEFORE UPDATE OF campaign_id ON content_items
WHEN NEW.campaign_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM content_campaigns WHERE id = NEW.campaign_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

CREATE TRIGGER trg_connected_accounts_integration_id_ins
BEFORE INSERT ON connected_accounts
WHEN NEW.integration_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM integrations WHERE id = NEW.integration_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

CREATE TRIGGER trg_connected_accounts_integration_id_upd
BEFORE UPDATE OF integration_id ON connected_accounts
WHEN NEW.integration_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM integrations WHERE id = NEW.integration_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

-- Rows never move between tenants.
CREATE TRIGGER trg_memberships_tenant_immutable
BEFORE UPDATE OF tenant_id ON memberships
WHEN NEW.tenant_id IS NOT OLD.tenant_id
BEGIN
  SELECT RAISE(ABORT, 'TENANT_IMMUTABLE');
END;

CREATE TRIGGER trg_business_profiles_tenant_immutable
BEFORE UPDATE OF tenant_id ON business_profiles
WHEN NEW.tenant_id IS NOT OLD.tenant_id
BEGIN
  SELECT RAISE(ABORT, 'TENANT_IMMUTABLE');
END;

CREATE TRIGGER trg_integrations_tenant_immutable
BEFORE UPDATE OF tenant_id ON integrations
WHEN NEW.tenant_id IS NOT OLD.tenant_id
BEGIN
  SELECT RAISE(ABORT, 'TENANT_IMMUTABLE');
END;

CREATE TRIGGER trg_connected_accounts_tenant_immutable
BEFORE UPDATE OF tenant_id ON connected_accounts
WHEN NEW.tenant_id IS NOT OLD.tenant_id
BEGIN
  SELECT RAISE(ABORT, 'TENANT_IMMUTABLE');
END;

CREATE TRIGGER trg_agent_runs_tenant_immutable
BEFORE UPDATE OF tenant_id ON agent_runs
WHEN NEW.tenant_id IS NOT OLD.tenant_id
BEGIN
  SELECT RAISE(ABORT, 'TENANT_IMMUTABLE');
END;

CREATE TRIGGER trg_prospects_tenant_immutable
BEFORE UPDATE OF tenant_id ON prospects
WHEN NEW.tenant_id IS NOT OLD.tenant_id
BEGIN
  SELECT RAISE(ABORT, 'TENANT_IMMUTABLE');
END;

CREATE TRIGGER trg_contacts_tenant_immutable
BEFORE UPDATE OF tenant_id ON contacts
WHEN NEW.tenant_id IS NOT OLD.tenant_id
BEGIN
  SELECT RAISE(ABORT, 'TENANT_IMMUTABLE');
END;

CREATE TRIGGER trg_conversations_tenant_immutable
BEFORE UPDATE OF tenant_id ON conversations
WHEN NEW.tenant_id IS NOT OLD.tenant_id
BEGIN
  SELECT RAISE(ABORT, 'TENANT_IMMUTABLE');
END;

CREATE TRIGGER trg_messages_tenant_immutable
BEFORE UPDATE OF tenant_id ON messages
WHEN NEW.tenant_id IS NOT OLD.tenant_id
BEGIN
  SELECT RAISE(ABORT, 'TENANT_IMMUTABLE');
END;

CREATE TRIGGER trg_content_campaigns_tenant_immutable
BEFORE UPDATE OF tenant_id ON content_campaigns
WHEN NEW.tenant_id IS NOT OLD.tenant_id
BEGIN
  SELECT RAISE(ABORT, 'TENANT_IMMUTABLE');
END;

CREATE TRIGGER trg_content_items_tenant_immutable
BEFORE UPDATE OF tenant_id ON content_items
WHEN NEW.tenant_id IS NOT OLD.tenant_id
BEGIN
  SELECT RAISE(ABORT, 'TENANT_IMMUTABLE');
END;

-- One timestamp format everywhere (ISO 8601 UTC); the baseline default wrote 'YYYY-MM-DD HH:MM:SS'.
UPDATE tenants SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at) WHERE created_at LIKE '____-__-__ %';
UPDATE tenants SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) WHERE updated_at LIKE '____-__-__ %';
UPDATE users SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at) WHERE created_at LIKE '____-__-__ %';
UPDATE users SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) WHERE updated_at LIKE '____-__-__ %';
UPDATE memberships SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at) WHERE created_at LIKE '____-__-__ %';
UPDATE memberships SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) WHERE updated_at LIKE '____-__-__ %';
UPDATE business_profiles SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at) WHERE created_at LIKE '____-__-__ %';
UPDATE business_profiles SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) WHERE updated_at LIKE '____-__-__ %';
UPDATE integrations SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at) WHERE created_at LIKE '____-__-__ %';
UPDATE integrations SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) WHERE updated_at LIKE '____-__-__ %';
UPDATE connected_accounts SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at) WHERE created_at LIKE '____-__-__ %';
UPDATE connected_accounts SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) WHERE updated_at LIKE '____-__-__ %';
UPDATE agent_runs SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at) WHERE created_at LIKE '____-__-__ %';
UPDATE prospects SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at) WHERE created_at LIKE '____-__-__ %';
UPDATE prospects SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) WHERE updated_at LIKE '____-__-__ %';
UPDATE contacts SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at) WHERE created_at LIKE '____-__-__ %';
UPDATE contacts SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) WHERE updated_at LIKE '____-__-__ %';
UPDATE conversations SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at) WHERE created_at LIKE '____-__-__ %';
UPDATE conversations SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) WHERE updated_at LIKE '____-__-__ %';
UPDATE messages SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at) WHERE created_at LIKE '____-__-__ %';
UPDATE content_campaigns SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at) WHERE created_at LIKE '____-__-__ %';
UPDATE content_campaigns SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) WHERE updated_at LIKE '____-__-__ %';
UPDATE content_items SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at) WHERE created_at LIKE '____-__-__ %';
UPDATE content_items SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) WHERE updated_at LIKE '____-__-__ %';
