import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../hooks/useAuth';
import { apiClient } from '../lib/api';
import {
  Target,
  FileText,
  Link2,
  Bot,
  Building2,
  Send,
} from 'lucide-react';

interface DashboardStats {
  prospects: { total: number; qualified: number; customers: number };
  content: { total: number; published: number; scheduled: number; draft: number };
  integrations: { connected: number; total: number };
  agents: { runs: number; tokens: number; cost: number };
  operations: { needsReview: number; awaitingApproval: number; confirmed: number; failed: number };
  activity: { operation_id: string; status: string; actor: string; reason: string | null; at: string }[];
}

function StatCard({
  title,
  value,
  icon: Icon,
  color,
}: {
  title: string;
  value: string | number;
  icon: React.ComponentType<{ className?: string }>;
  color: string;
}) {
  return (
    <div className="card">
      <div className="card-body">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-sm font-medium text-gray-500">{title}</p>
            <p className="text-3xl font-bold text-gray-900 mt-1">{value}</p>
          </div>
          <div className={`p-3 rounded-xl bg-${color}/10`}>
            <Icon className={`w-6 h-6 text-${color}`} />
          </div>
        </div>
      </div>
    </div>
  );
}

function ActivityItem({
  icon: Icon,
  title,
  description,
  time,
  color,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  time: string;
  color: string;
}) {
  return (
    <div className="flex items-start gap-4 py-3 border-b border-gray-100 last:border-0">
      <div className={`p-2 rounded-lg bg-${color}/10`}>
        <Icon className={`w-5 h-5 text-${color}`} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-gray-900">{title}</p>
        <p className="text-sm text-gray-500 mt-0.5">{description}</p>
      </div>
      <span className="text-xs text-gray-400 whitespace-nowrap">{time}</span>
    </div>
  );
}

export function DashboardPage() {
  const { user } = useAuth();

  const { data: stats, isLoading } = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: () => apiClient.get<DashboardStats>('/dashboard/stats'),
    enabled: !!user?.tenantId,
  });

  if (!user?.tenantId) {
    return (
      <div className="empty-state animate-fade-in">
        <div className="empty-state-icon">
          <Building2 className="w-12 h-12" />
        </div>
        <h3 className="empty-state-title">No workspace selected</h3>
        <p className="empty-state-description">Select or create a workspace to view your dashboard</p>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="card">
            <div className="card-body">
              <div className="skeleton h-4 w-1/4 mb-2" />
              <div className="skeleton h-8 w-1/2" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="animate-fade-in">
      {/* Header */}
      <div className="page-header">
        <h1 className="page-title">Dashboard</h1>
        <p className="page-subtitle">Welcome back, {user.firstName}! Here's what's happening with your workspace.</p>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        <StatCard
          title="Prospects"
          value={stats?.prospects.total || 0}
          icon={Target}
          color="primary"
        />
        <StatCard
          title="Content items"
          value={stats?.content.total || 0}
          icon={FileText}
          color="success"
        />
        <StatCard
          title="Integrations"
          value={`${stats?.integrations.connected || 0}/${stats?.integrations.total || 0}`}
          icon={Link2}
          color="secondary"
        />
        <StatCard
          title="AI Usage"
          value={`$${(stats?.agents.cost || 0).toFixed(2)}`}
          icon={Bot}
          color="warning"
        />
      </div>

      {stats && stats.operations.awaitingApproval + stats.operations.needsReview > 0 && (
        <a href="/outreach" className="alert alert-warning block mb-8">
          {stats.operations.awaitingApproval} message(s) waiting for approval, {stats.operations.needsReview} need review
        </a>
      )}

      {/* Charts & Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Pipeline Overview */}
        <div className="card">
          <div className="card-header">
            <h2 className="text-lg font-semibold text-gray-900">Sales Pipeline</h2>
          </div>
          <div className="card-body">
            <div className="space-y-4">
              {[
                { label: 'All', value: stats?.prospects.total || 0, color: 'gray' },
                { label: 'Qualified', value: stats?.prospects.qualified || 0, color: 'primary' },
                { label: 'Customers', value: stats?.prospects.customers || 0, color: 'success' },
              ].map((stage) => (
                <div key={stage.label} className="flex items-center gap-4">
                  <span className="w-24 text-sm font-medium text-gray-600">{stage.label}</span>
                  <div className="flex-1 h-3 bg-gray-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 bg-${stage.color}-500`}
                      style={{ width: `${stats?.prospects.total ? (stage.value / stats.prospects.total) * 100 : 0}%` }}
                    />
                  </div>
                  <span className="w-16 text-sm font-medium text-gray-900 text-right">{stage.value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Recent Activity */}
        <div className="card">
          <div className="card-header flex items-center justify-between">
            <h2 className="text-lg font-semibold text-gray-900">Recent Activity</h2>
            <a className="btn btn-ghost btn-sm" href="/outreach">Open outreach</a>
          </div>
          <div className="card-body p-0">
            {(stats?.activity ?? []).map((event) => (
              <ActivityItem
                key={`${event.operation_id}${event.status}${event.at}`}
                icon={Send}
                title={`WhatsApp message: ${event.status.replace('_', ' ').toLowerCase()}`}
                description={event.reason ?? `by ${event.actor}`}
                time={new Date(event.at).toLocaleString()}
                color="primary"
              />
            ))}
            {!stats?.activity.length && <p className="p-6 text-sm text-gray-500">Nothing yet. Drafts, approvals and deliveries appear here.</p>}
          </div>
        </div>

        {/* Quick Actions */}
        <div className="card">
          <div className="card-header">
            <h2 className="text-lg font-semibold text-gray-900">Quick Actions</h2>
          </div>
          <div className="card-body">
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: 'Add Prospect', href: '/prospects', icon: Target, color: 'primary' },
                { label: 'Create Content', href: '/content', icon: FileText, color: 'success' },
                { label: 'Run AI Agent', href: '/agents', icon: Bot, color: 'secondary' },
                { label: 'Connect Account', href: '/integrations', icon: Link2, color: 'warning' },
              ].map((action) => (
                <a
                  key={action.label}
                  href={action.href}
                  className="card p-4 hover:border-primary/50 transition-colors group"
                >
                  <div className={`p-2 rounded-lg bg-${action.color}/10 group-hover:bg-${action.color}/20 transition-colors`}>
                    <action.icon className={`w-5 h-5 text-${action.color}`} />
                  </div>
                  <p className="text-sm font-medium text-gray-900 mt-2">{action.label}</p>
                </a>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}