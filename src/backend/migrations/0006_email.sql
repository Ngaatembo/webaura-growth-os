-- Consent for email, kept apart from WhatsApp consent: agreeing to one is not
-- agreeing to the other. The opt-out (do_not_contact_at) covers both.

ALTER TABLE contacts ADD COLUMN email_opt_in_at TEXT;
ALTER TABLE contacts ADD COLUMN email_opt_in_source TEXT;

-- Opt-outs are looked up by address, so older rows need the spelling the API
-- already enforces on new ones.
UPDATE contacts SET email = lower(trim(email)) WHERE email <> lower(trim(email));
CREATE INDEX idx_contacts_tenant_email ON contacts(tenant_id, email);
