-- Row Level Security Policies for WebAura Growth OS

-- Enable RLS on all tenant-owned tables
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE connected_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE prospects ENABLE ROW LEVEL SECURITY;
ALTER TABLE contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE content_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE content_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_records ENABLE ROW LEVEL SECURITY;

-- Function to get current tenant ID from JWT
CREATE OR REPLACE FUNCTION current_tenant_id()
RETURNS UUID AS $$
DECLARE
  tenant_id UUID;
BEGIN
  -- Extract tenant_id from JWT claims
  -- This assumes JWT contains a 'tenant_id' claim
  SELECT auth.jwt_claims->>'tenant_id' INTO tenant_id;
  RETURN tenant_id;
EXCEPTION
  WHEN OTHERS THEN
    RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to check if user has access to tenant
CREATE OR REPLACE FUNCTION has_tenant_access(tenant_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
  user_id UUID;
  membership RECORD;
BEGIN
  -- Get authenticated user ID
  SELECT auth.uid() INTO user_id;

  IF user_id IS NULL THEN
    RETURN FALSE;
  END IF;

  -- Check if user is a member of the tenant
  SELECT 1 INTO membership
  FROM memberships
  WHERE tenant_id = has_tenant_access.tenant_id
    AND user_id = user_id
    AND status = 'active'
  LIMIT 1;

  RETURN FOUND;
EXCEPTION
  WHEN OTHERS THEN
    RETURN FALSE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Tenants policies (only platform admins can manage tenants)
CREATE POLICY "Platform admins can view tenants" ON tenants
  FOR SELECT USING (auth.jwt_claims->>'role' = 'platform_admin');

CREATE POLICY "Platform admins can create tenants" ON tenants
  FOR INSERT WITH CHECK (auth.jwt_claims->>'role' = 'platform_admin');

CREATE POLICY "Platform admins can update tenants" ON tenants
  FOR UPDATE USING (auth.jwt_claims->>'role' = 'platform_admin');

CREATE POLICY "Platform admins can delete tenants" ON tenants
  FOR DELETE USING (auth.jwt_claims->>'role' = 'platform_admin');

-- Business profiles policies
CREATE POLICY "Tenants can view own business profile" ON business_profiles
  FOR SELECT USING (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can insert own business profile" ON business_profiles
  FOR INSERT WITH CHECK (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can update own business profile" ON business_profiles
  FOR UPDATE USING (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can delete own business profile" ON business_profiles
  FOR DELETE USING (
    has_tenant_access(tenant_id)
  );

-- Integrations policies
CREATE POLICY "Tenants can view own integrations" ON integrations
  FOR SELECT USING (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can insert own integrations" ON integrations
  FOR INSERT WITH CHECK (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can update own integrations" ON integrations
  FOR UPDATE USING (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can delete own integrations" ON integrations
  FOR DELETE USING (
    has_tenant_access(tenant_id)
  );

-- Connected accounts policies
CREATE POLICY "Tenants can view own connected accounts" ON connected_accounts
  FOR SELECT USING (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can insert own connected accounts" ON connected_accounts
  FOR INSERT WITH CHECK (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can update own connected accounts" ON connected_accounts
  FOR UPDATE USING (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can delete own connected accounts" ON connected_accounts
  FOR DELETE USING (
    has_tenant_access(tenant_id)
  );

-- Prospects policies
CREATE POLICY "Tenants can view own prospects" ON prospects
  FOR SELECT USING (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can insert own prospects" ON prospects
  FOR INSERT WITH CHECK (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can update own prospects" ON prospects
  FOR UPDATE USING (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can delete own prospects" ON prospects
  FOR DELETE USING (
    has_tenant_access(tenant_id)
  );

-- Contacts policies
CREATE POLICY "Tenants can view own contacts" ON contacts
  FOR SELECT USING (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can insert own contacts" ON contacts
  FOR INSERT WITH CHECK (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can update own contacts" ON contacts
  FOR UPDATE USING (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can delete own contacts" ON contacts
  FOR DELETE USING (
    has_tenant_access(tenant_id)
  );

-- Conversations policies
CREATE POLICY "Tenants can view own conversations" ON conversations
  FOR SELECT USING (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can insert own conversations" ON conversations
  FOR INSERT WITH CHECK (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can update own conversations" ON conversations
  FOR UPDATE USING (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can delete own conversations" ON conversations
  FOR DELETE USING (
    has_tenant_access(tenant_id)
  );

-- Messages policies
CREATE POLICY "Tenants can view own messages" ON messages
  FOR SELECT USING (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can insert own messages" ON messages
  FOR INSERT WITH CHECK (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can update own messages" ON messages
  FOR UPDATE USING (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can delete own messages" ON messages
  FOR DELETE USING (
    has_tenant_access(tenant_id)
  );

-- Content campaigns policies
CREATE POLICY "Tenants can view own content campaigns" ON content_campaigns
  FOR SELECT USING (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can insert own content campaigns" ON content_campaigns
  FOR INSERT WITH CHECK (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can update own content campaigns" ON content_campaigns
  FOR UPDATE USING (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can delete own content campaigns" ON content_campaigns
  FOR DELETE USING (
    has_tenant_access(tenant_id)
  );

-- Content items policies
CREATE POLICY "Tenants can view own content items" ON content_items
  FOR SELECT USING (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can insert own content items" ON content_items
  FOR INSERT WITH CHECK (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can update own content items" ON content_items
  FOR UPDATE USING (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can delete own content items" ON content_items
  FOR DELETE USING (
    has_tenant_access(tenant_id)
  );

-- Agent runs policies
CREATE POLICY "Tenants can view own agent runs" ON agent_runs
  FOR SELECT USING (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can insert own agent runs" ON agent_runs
  FOR INSERT WITH CHECK (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can update own agent runs" ON agent_runs
  FOR UPDATE USING (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "Tenants can delete own agent runs" ON agent_runs
  FOR DELETE USING (
    has_tenant_access(tenant_id)
  );

-- Usage records policies
CREATE POLICY "Tenants can view own usage" ON usage_records
  FOR SELECT USING (
    has_tenant_access(tenant_id)
  );

CREATE POLICY "System can insert usage records" ON usage_records
  FOR INSERT WITH CHECK (auth.jwt_claims->>'role' = 'system');

-- Public access for certain tables
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public can view users" ON users
  FOR SELECT USING (true);

-- Set up trigger to update timestamps
CREATE OR REPLACE FUNCTION handle_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Create triggers for timestamp updates
CREATE TRIGGER handle_tenants_updated_at
  BEFORE UPDATE ON tenants
  FOR EACH ROW
  EXECUTE FUNCTION handle_updated_at();

CREATE TRIGGER handle_business_profiles_updated_at
  BEFORE UPDATE ON business_profiles
  FOR EACH ROW
  EXECUTE FUNCTION handle_updated_at();

CREATE TRIGGER handle_integrations_updated_at
  BEFORE UPDATE ON integrations
  FOR EACH ROW
  EXECUTE FUNCTION handle_updated_at();

CREATE TRIGGER handle_connected_accounts_updated_at
  BEFORE UPDATE ON connected_accounts
  FOR EACH ROW
  EXECUTE FUNCTION handle_updated_at();

CREATE TRIGGER handle_prospects_updated_at
  BEFORE UPDATE ON prospects
  FOR EACH ROW
  EXECUTE FUNCTION handle_updated_at();

CREATE TRIGGER handle_contacts_updated_at
  BEFORE UPDATE ON contacts
  FOR EACH ROW
  EXECUTE FUNCTION handle_updated_at();

CREATE TRIGGER handle_conversations_updated_at
  BEFORE UPDATE ON conversations
  FOR EACH ROW
  EXECUTE FUNCTION handle_updated_at();

CREATE TRIGGER handle_content_campaigns_updated_at
  BEFORE UPDATE ON content_campaigns
  FOR EACH ROW
  EXECUTE FUNCTION handle_updated_at();

CREATE TRIGGER handle_content_items_updated_at
  BEFORE UPDATE ON content_items
  FOR EACH ROW
  EXECUTE FUNCTION handle_updated_at();

CREATE TRIGGER handle_agent_runs_updated_at
  BEFORE UPDATE ON agent_runs
  FOR EACH ROW
  EXECUTE FUNCTION handle_updated_at();

CREATE TRIGGER handle_subscriptions_updated_at
  BEFORE UPDATE ON subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION handle_updated_at();