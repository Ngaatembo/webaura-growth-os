-- RLS Policy Tests for WebAura Growth OS
-- These tests verify that multi-tenant isolation works correctly

-- Test setup: Create two tenants and users
-- Tenant A
INSERT INTO tenants (id, name, slug, business_type) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Tenant A', 'tenant-a', 'agency');

-- Tenant B
INSERT INTO tenants (id, name, slug, business_type) VALUES
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Tenant B', 'tenant-b', 'ecommerce');

-- Users
INSERT INTO users (id, email, password_hash, first_name, last_name) VALUES
  ('11111111-1111-1111-1111-111111111111', 'user-a@tenant-a.com', 'hash', 'User', 'A'),
  ('22222222-2222-2222-2222-222222222222', 'user-b@tenant-b.com', 'hash', 'User', 'B');

-- Memberships
INSERT INTO memberships (tenant_id, user_id, role, status) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'owner', 'active'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '22222222-2222-2222-2222-222222222222', 'owner', 'active');

-- Test data for Tenant A
INSERT INTO prospects (tenant_id, name, company, status, lead_score) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Prospect A1', 'Company A1', 'new', 50),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Prospect A2', 'Company A2', 'qualified', 85);

-- Test data for Tenant B
INSERT INTO prospects (tenant_id, name, company, status, lead_score) VALUES
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Prospect B1', 'Company B1', 'new', 30),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Prospect B2', 'Company B2', 'customer', 100);

-- =============================================
-- TEST 1: Tenant A user can only see Tenant A prospects
-- =============================================
-- Simulate Tenant A user context
SET LOCAL jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "tenant_id": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", "role": "owner"}'::jsonb;

SELECT 'TEST 1: Tenant A user sees only Tenant A prospects' as test_name;
SELECT count(*) as tenant_a_prospects_count FROM prospects;
-- Expected: 2

-- =============================================
-- TEST 2: Tenant B user can only see Tenant B prospects
-- =============================================
SET LOCAL jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "tenant_id": "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", "role": "owner"}'::jsonb;

SELECT 'TEST 2: Tenant B user sees only Tenant B prospects' as test_name;
SELECT count(*) as tenant_b_prospects_count FROM prospects;
-- Expected: 2

-- =============================================
-- TEST 3: Tenant A user cannot insert into Tenant B
-- =============================================
SET LOCAL jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "tenant_id": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", "role": "owner"}'::jsonb;

SELECT 'TEST 3: Tenant A user cannot insert into Tenant B' as test_name;
INSERT INTO prospects (tenant_id, name, company, status) VALUES
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Malicious Insert', 'Bad Corp', 'new');
-- Expected: ERROR - policy violation

-- =============================================
-- TEST 4: Tenant A user cannot update Tenant B data
-- =============================================
SET LOCAL jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "tenant_id": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", "role": "owner"}'::jsonb;

SELECT 'TEST 4: Tenant A user cannot update Tenant B data' as test_name;
UPDATE prospects SET name = 'Hacked' WHERE tenant_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
-- Expected: 0 rows affected

-- =============================================
-- TEST 5: Tenant A user cannot delete Tenant B data
-- =============================================
SET LOCAL jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "tenant_id": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", "role": "owner"}'::jsonb;

SELECT 'TEST 5: Tenant A user cannot delete Tenant B data' as test_name;
DELETE FROM prospects WHERE tenant_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
-- Expected: 0 rows affected

-- =============================================
-- TEST 6: Platform admin can see all tenants
-- =============================================
SET LOCAL jwt.claims = '{"sub": "admin-1", "role": "platform_admin"}'::jsonb;

SELECT 'TEST 6: Platform admin sees all tenants' as test_name;
SELECT count(*) as all_tenants_count FROM tenants;
-- Expected: 2

-- =============================================
-- TEST 7: Cross-tenant membership validation
-- =============================================
-- User A tries to access Tenant B with explicit tenant_id
SET LOCAL jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "tenant_id": "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", "role": "owner"}'::jsonb;

SELECT 'TEST 7: User A with Tenant B context (no membership)' as test_name;
SELECT count(*) as prospects_count FROM prospects;
-- Expected: 0 (because has_tenant_access returns false)

-- =============================================
-- TEST 8: Integration isolation
-- =============================================
SET LOCAL jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "tenant_id": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", "role": "owner"}'::jsonb;

INSERT INTO integrations (tenant_id, provider, provider_type, name, config, status) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'facebook', 'social', 'FB Page', '{}', 'connected'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'instagram', 'social', 'IG Account', '{}', 'connected');

SELECT 'TEST 8: Tenant A sees only own integrations' as test_name;
SELECT count(*) as integrations_count FROM integrations;
-- Expected: 1

-- =============================================
-- TEST 9: Connected account isolation
-- =============================================
SET LOCAL jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "tenant_id": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", "role": "owner"}'::jsonb;

INSERT INTO connected_accounts (tenant_id, integration_id, provider, account_id, account_name, access_token, refresh_token) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (SELECT id FROM integrations WHERE tenant_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' LIMIT 1), 'facebook', 'acc-1', 'FB Page 1', 'token1', 'refresh1'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', (SELECT id FROM integrations WHERE tenant_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' LIMIT 1), 'instagram', 'acc-2', 'IG Account 1', 'token2', 'refresh2');

SELECT 'TEST 9: Tenant A sees only own connected accounts' as test_name;
SELECT count(*) as accounts_count FROM connected_accounts;
-- Expected: 1

-- =============================================
-- TEST 10: Agent run isolation
-- =============================================
SET LOCAL jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "tenant_id": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", "role": "owner"}'::jsonb;

INSERT INTO agent_runs (tenant_id, agent_id, user_id, input, status) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', gen_random_uuid(), '11111111-1111-1111-1111-111111111111', '{}', 'completed'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', gen_random_uuid(), '22222222-2222-2222-2222-222222222222', '{}', 'completed');

SELECT 'TEST 10: Tenant A sees only own agent runs' as test_name;
SELECT count(*) as runs_count FROM agent_runs;
-- Expected: 1

-- =============================================
-- TEST 11: Content isolation
-- =============================================
SET LOCAL jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "tenant_id": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", "role": "owner"}'::jsonb;

INSERT INTO content_campaigns (tenant_id, name, status) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Campaign A', 'active'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Campaign B', 'active');

INSERT INTO content_items (tenant_id, campaign_id, title, content_type, platform, status) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (SELECT id FROM content_campaigns WHERE tenant_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' LIMIT 1), 'Post A1', 'post', 'linkedin', 'published'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', (SELECT id FROM content_campaigns WHERE tenant_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' LIMIT 1), 'Post B1', 'post', 'twitter', 'draft');

SELECT 'TEST 11: Tenant A sees only own content' as test_name;
SELECT count(*) as content_count FROM content_items;
-- Expected: 1

-- =============================================
-- TEST 12: Conversation and message isolation
-- =============================================
SET LOCAL jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "tenant_id": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", "role": "owner"}'::jsonb;

INSERT INTO conversations (tenant_id, channel, status) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'email', 'open'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'whatsapp', 'open');

INSERT INTO messages (tenant_id, conversation_id, type, direction, content) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', (SELECT id FROM conversations WHERE tenant_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' LIMIT 1), 'inbound', 'incoming', 'Hello from Tenant A'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', (SELECT id FROM conversations WHERE tenant_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' LIMIT 1), 'inbound', 'incoming', 'Hello from Tenant B');

SELECT 'TEST 12: Tenant A sees only own messages' as test_name;
SELECT count(*) as messages_count FROM messages;
-- Expected: 1

-- =============================================
-- SUMMARY
-- =============================================
SELECT 'All RLS isolation tests completed' as summary;
-- Cleanup (run manually if needed)
-- DELETE FROM messages WHERE tenant_id IN ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
-- DELETE FROM conversations WHERE tenant_id IN ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
-- DELETE FROM content_items WHERE tenant_id IN ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
-- DELETE FROM content_campaigns WHERE tenant_id IN ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
-- DELETE FROM agent_runs WHERE tenant_id IN ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
-- DELETE FROM connected_accounts WHERE tenant_id IN ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
-- DELETE FROM integrations WHERE tenant_id IN ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
-- DELETE FROM prospects WHERE tenant_id IN ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
-- DELETE FROM memberships WHERE tenant_id IN ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
-- DELETE FROM users WHERE id IN ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222');
-- DELETE FROM tenants WHERE id IN ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');