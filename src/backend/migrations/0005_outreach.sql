-- Consent, message provenance and provider webhooks for WhatsApp outreach.

ALTER TABLE contacts ADD COLUMN whatsapp_opt_in_at TEXT;
ALTER TABLE contacts ADD COLUMN whatsapp_opt_in_source TEXT;
ALTER TABLE contacts ADD COLUMN do_not_contact_at TEXT;
CREATE INDEX idx_contacts_tenant_phone ON contacts(tenant_id, phone);
CREATE INDEX idx_contacts_tenant_prospect ON contacts(tenant_id, prospect_id);

ALTER TABLE messages ADD COLUMN operation_id TEXT REFERENCES operations(id) ON DELETE SET NULL;
ALTER TABLE messages ADD COLUMN provider_ref TEXT;
CREATE UNIQUE INDEX idx_messages_provider_ref ON messages(tenant_id, provider_ref) WHERE provider_ref IS NOT NULL;

-- Provider callbacks are stored before they are applied: a delivery receipt can
-- arrive before we have recorded the send it belongs to.
CREATE TABLE webhook_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  event_key TEXT NOT NULL,
  provider_ref TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  processed_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (provider, event_key)
);
CREATE INDEX idx_webhook_events_ref ON webhook_events(tenant_id, provider_ref);
CREATE INDEX idx_webhook_events_pending ON webhook_events(created_at) WHERE processed_at IS NULL;

CREATE TRIGGER trg_messages_operation_id_ins
BEFORE INSERT ON messages
WHEN NEW.operation_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM operations WHERE id = NEW.operation_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

CREATE TRIGGER trg_messages_operation_id_upd
BEFORE UPDATE OF operation_id ON messages
WHEN NEW.operation_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM operations WHERE id = NEW.operation_id AND tenant_id = NEW.tenant_id)
BEGIN
  SELECT RAISE(ABORT, 'CROSS_TENANT_REFERENCE');
END;

CREATE TRIGGER trg_webhook_events_tenant_immutable
BEFORE UPDATE OF tenant_id ON webhook_events
WHEN NEW.tenant_id IS NOT OLD.tenant_id
BEGIN
  SELECT RAISE(ABORT, 'TENANT_IMMUTABLE');
END;

