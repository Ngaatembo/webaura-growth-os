-- Migration 002: Workflows, Approvals, Scheduled Tasks, and Analytics

-- Workflows table
CREATE TABLE workflows (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    workflow_id TEXT NOT NULL,
    tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE NOT NULL,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed', 'paused', 'cancelled')),
    current_step TEXT,
    input JSONB NOT NULL DEFAULT '{}',
    output JSONB,
    error TEXT,
    steps JSONB NOT NULL DEFAULT '[]',
    started_at TIMESTAMPTZ DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Approvals table
CREATE TABLE approvals (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE NOT NULL,
    workflow_execution_id UUID REFERENCES workflows(id) ON DELETE SET NULL,
    step_id TEXT,
    requested_by UUID REFERENCES users(id) ON DELETE SET NULL NOT NULL,
    required_role TEXT NOT NULL CHECK (required_role IN ('owner', 'admin', 'manager', 'approver')),
    message TEXT NOT NULL,
    data JSONB NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
    approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
    approved_at TIMESTAMPTZ,
    rejected_reason TEXT,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Scheduled tasks table
CREATE TABLE scheduled_tasks (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE NOT NULL,
    name TEXT NOT NULL,
    workflow_id TEXT,
    cron_expression TEXT NOT NULL,
    input JSONB NOT NULL DEFAULT '{}',
    is_active BOOLEAN DEFAULT true,
    last_run_at TIMESTAMPTZ,
    next_run_at TIMESTAMPTZ,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Analytics snapshots table
CREATE TABLE analytics_snapshots (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE NOT NULL,
    source TEXT NOT NULL,
    date DATE NOT NULL,
    channel TEXT,
    metrics JSONB NOT NULL DEFAULT '{}',
    metadata JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(tenant_id, source, date, channel)
);

-- Social posts table (for published content tracking)
CREATE TABLE social_posts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE NOT NULL,
    content_item_id UUID REFERENCES content_items(id) ON DELETE SET NULL,
    platform TEXT NOT NULL,
    external_id TEXT,
    url TEXT,
    status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'failed', 'deleted')),
    published_at TIMESTAMPTZ DEFAULT NOW(),
    engagement JSONB,
    metadata JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Model benchmarks table
CREATE TABLE model_benchmarks (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    tasks JSONB NOT NULL,
    models TEXT[] NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed')),
    results JSONB NOT NULL DEFAULT '[]',
    summary JSONB,
    started_at TIMESTAMPTZ DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Notifications table
CREATE TABLE notifications (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE NOT NULL,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    type TEXT NOT NULL CHECK (type IN ('email', 'in_app', 'push', 'webhook')),
    template TEXT,
    subject TEXT,
    content TEXT,
    data JSONB,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'read')),
    sent_at TIMESTAMPTZ,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Support tickets table
CREATE TABLE support_tickets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE NOT NULL,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    subject TEXT NOT NULL,
    description TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting_customer', 'resolved', 'closed')),
    priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
    category TEXT,
    assigned_to UUID REFERENCES users(id) ON DELETE SET NULL,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Media assets table
CREATE TABLE media_assets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('image', 'video', 'document', 'audio')),
    mime_type TEXT,
    size_bytes BIGINT,
    url TEXT NOT NULL,
    thumbnail_url TEXT,
    width INTEGER,
    height INTEGER,
    duration_seconds INTEGER,
    metadata JSONB,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Audit logs table
CREATE TABLE audit_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    resource_id TEXT,
    old_values JSONB,
    new_values JSONB,
    ip_address INET,
    user_agent TEXT,
    metadata JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes for performance
CREATE INDEX idx_workflows_tenant_status ON workflows(tenant_id, status);
CREATE INDEX idx_workflows_user ON workflows(user_id);
CREATE INDEX idx_approvals_tenant_status ON approvals(tenant_id, status);
CREATE INDEX idx_approvals_required_role ON approvals(required_role, status);
CREATE INDEX idx_scheduled_tasks_tenant_active ON scheduled_tasks(tenant_id, is_active);
CREATE INDEX idx_scheduled_tasks_next_run ON scheduled_tasks(next_run_at) WHERE is_active = true;
CREATE INDEX idx_analytics_snapshots_tenant_date ON analytics_snapshots(tenant_id, date DESC);
CREATE INDEX idx_social_posts_tenant_platform ON social_posts(tenant_id, platform);
CREATE INDEX idx_notifications_tenant_user_status ON notifications(tenant_id, user_id, status);
CREATE INDEX idx_support_tickets_tenant_status ON support_tickets(tenant_id, status);
CREATE INDEX idx_media_assets_tenant_type ON media_assets(tenant_id, type);
CREATE INDEX idx_audit_logs_tenant_created ON audit_logs(tenant_id, created_at DESC);
CREATE INDEX idx_audit_logs_resource ON audit_logs(resource_type, resource_id);

-- RLS Policies for new tables
ALTER TABLE workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE scheduled_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE analytics_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE social_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE model_benchmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE media_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Workflows policies
CREATE POLICY "Tenants can view own workflows" ON workflows
  FOR SELECT USING (has_tenant_access(tenant_id));

CREATE POLICY "Tenants can insert own workflows" ON workflows
  FOR INSERT WITH CHECK (has_tenant_access(tenant_id));

CREATE POLICY "Tenants can update own workflows" ON workflows
  FOR UPDATE USING (has_tenant_access(tenant_id));

CREATE POLICY "System can insert workflows" ON workflows
  FOR INSERT WITH CHECK (auth.jwt_claims->>'role' = 'system');

-- Approvals policies
CREATE POLICY "Tenants can view own approvals" ON approvals
  FOR SELECT USING (has_tenant_access(tenant_id));

CREATE POLICY "Tenants can insert own approvals" ON approvals
  FOR INSERT WITH CHECK (has_tenant_access(tenant_id));

CREATE POLICY "Tenants can update own approvals" ON approvals
  FOR UPDATE USING (has_tenant_access(tenant_id));

CREATE POLICY "Approvers can update approvals" ON approvals
  FOR UPDATE USING (
    has_tenant_access(tenant_id) AND
    auth.jwt_claims->>'role' IN ('owner', 'admin', 'manager', 'approver')
  );

-- Scheduled tasks policies
CREATE POLICY "Tenants can view own scheduled tasks" ON scheduled_tasks
  FOR SELECT USING (has_tenant_access(tenant_id));

CREATE POLICY "Tenants can manage own scheduled tasks" ON scheduled_tasks
  FOR ALL USING (has_tenant_access(tenant_id));

-- Analytics snapshots policies
CREATE POLICY "Tenants can view own analytics" ON analytics_snapshots
  FOR SELECT USING (has_tenant_access(tenant_id));

CREATE POLICY "System can insert analytics" ON analytics_snapshots
  FOR INSERT WITH CHECK (auth.jwt_claims->>'role' = 'system');

-- Social posts policies
CREATE POLICY "Tenants can view own social posts" ON social_posts
  FOR SELECT USING (has_tenant_access(tenant_id));

CREATE POLICY "Tenants can insert own social posts" ON social_posts
  FOR INSERT WITH CHECK (has_tenant_access(tenant_id));

CREATE POLICY "Tenants can update own social posts" ON social_posts
  FOR UPDATE USING (has_tenant_access(tenant_id));

-- Model benchmarks policies (platform admin only)
CREATE POLICY "Platform admins can view benchmarks" ON model_benchmarks
  FOR SELECT USING (auth.jwt_claims->>'role' = 'platform_admin');

CREATE POLICY "Platform admins can manage benchmarks" ON model_benchmarks
  FOR ALL USING (auth.jwt_claims->>'role' = 'platform_admin');

-- Notifications policies
CREATE POLICY "Users can view own notifications" ON notifications
  FOR SELECT USING (
    has_tenant_access(tenant_id) AND
    (user_id = auth.uid() OR user_id IS NULL)
  );

CREATE POLICY "Users can update own notifications" ON notifications
  FOR UPDATE USING (
    has_tenant_access(tenant_id) AND
    user_id = auth.uid()
  );

CREATE POLICY "System can insert notifications" ON notifications
  FOR INSERT WITH CHECK (auth.jwt_claims->>'role' = 'system');

-- Support tickets policies
CREATE POLICY "Tenants can view own support tickets" ON support_tickets
  FOR SELECT USING (has_tenant_access(tenant_id));

CREATE POLICY "Tenants can create support tickets" ON support_tickets
  FOR INSERT WITH CHECK (has_tenant_access(tenant_id));

CREATE POLICY "Tenants can update own support tickets" ON support_tickets
  FOR UPDATE USING (has_tenant_access(tenant_id));

CREATE POLICY "Support staff can view all tickets" ON support_tickets
  FOR SELECT USING (auth.jwt_claims->>'role' IN ('platform_admin', 'support'));

-- Media assets policies
CREATE POLICY "Tenants can view own media assets" ON media_assets
  FOR SELECT USING (has_tenant_access(tenant_id));

CREATE POLICY "Tenants can manage own media assets" ON media_assets
  FOR ALL USING (has_tenant_access(tenant_id));

-- Audit logs policies (read-only for tenants, full for platform admins)
CREATE POLICY "Tenants can view own audit logs" ON audit_logs
  FOR SELECT USING (has_tenant_access(tenant_id));

CREATE POLICY "Platform admins can view all audit logs" ON audit_logs
  FOR SELECT USING (auth.jwt_claims->>'role' = 'platform_admin');

CREATE POLICY "System can insert audit logs" ON audit_logs
  FOR INSERT WITH CHECK (auth.jwt_claims->>'role' = 'system');

-- Triggers for updated_at
CREATE TRIGGER handle_workflows_updated_at
  BEFORE UPDATE ON workflows
  FOR EACH ROW EXECUTE FUNCTION handle_updated_at();

CREATE TRIGGER handle_approvals_updated_at
  BEFORE UPDATE ON approvals
  FOR EACH ROW EXECUTE FUNCTION handle_updated_at();

CREATE TRIGGER handle_scheduled_tasks_updated_at
  BEFORE UPDATE ON scheduled_tasks
  FOR EACH ROW EXECUTE FUNCTION handle_updated_at();

CREATE TRIGGER handle_support_tickets_updated_at
  BEFORE UPDATE ON support_tickets
  FOR EACH ROW EXECUTE FUNCTION handle_updated_at();

CREATE TRIGGER handle_media_assets_updated_at
  BEFORE UPDATE ON media_assets
  FOR EACH ROW EXECUTE FUNCTION handle_updated_at();