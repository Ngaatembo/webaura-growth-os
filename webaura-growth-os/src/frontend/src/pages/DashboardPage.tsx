import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../hooks/useAuth';
import { apiClient } from '../lib/api';
import {
  Users,
  Target,
  FileText,
  Link2,
  Bot,
  TrendingUp,
  DollarSign,
  Clock,
  ArrowUpRight,
  ArrowDownRight,
} from 'lucide-react';

interface DashboardStats {
  prospects: { total: number; qualified: number; customers: number };
  content: { total: number; published: number; scheduled: number; draft: number };
  integrations: { connected: number; total: number };
  agents: { runs: number; tokens: number; cost: number };
  revenue: { mrr: number; arr: number; growth: number };
}

function StatCard({
  title,
  value,
  change,
  icon: Icon,
  color,
}: {
  title: string;
  value: string | number;
  change?: { value: number; label: string };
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
            {change && (
              <div className={`flex items-center gap-1 mt-2 ${change.value >= 0 ? 'text-success' : 'text-danger'}`}>
                {change.value >= 0 ? (
                  <ArrowUpRight className="w-4 h-4" />
                ) : (
                  <ArrowDownRight className="w-4 h-4" />
                )}
                <span className="text-sm font-medium">{Math.abs(change.value)}%</span>
                <span className="text-sm text-gray-500">{change.label}</span>
              </div>
            )}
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

  const activities = [
    {
      icon: Target,
      title: 'New prospect added',
      description: 'Acme Corp added to pipeline',
      time: '2 min ago',
      color: 'primary',
    },
    {
      icon: FileText,
      title: 'Content published',
      description: 'LinkedIn post went live',
      time: '15 min ago',
      color: 'success',
    },
    {
      icon: Bot,
      title: 'Agent completed',
      description: 'Market research agent finished',
      time: '1 hour ago',
      color: 'secondary',
    },
    {
      icon: Users,
      title: 'Team member invited',
      description: 'Sarah joined as Manager',
      time: '3 hours ago',
      color: 'warning',
    },
  ];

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
          change={{ value: 12, label: 'vs last week' }}
          icon={Target}
          color="primary"
        />
        <StatCard
          title="Content"
          value={stats?.content.published || 0}
          change={{ value: 8, label: 'published this month' }}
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
          change={{ value: -5, label: 'cost this month' }}
          icon={Bot}
          color="warning"
        />
      </div>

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
                { label: 'New', value: stats?.prospects.total || 0, color: 'gray' },
                { label: 'Contacted', value: Math.floor((stats?.prospects.total || 0) * 0.3), color: 'blue' },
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
            <button className="btn btn-ghost btn-sm">View all</button>
          </div>
          <div className="card-body p-0">
            {activities.map((activity, index) => (
              <ActivityItem key={index} {...activity} />
            ))}
          </div>
        </div>

        {/* Content Calendar Preview */}
        <div className="card">
          <div className="card-header flex items-center justify-between">
            <h2 className="text-lg font-semibold text-gray-900">Upcoming Content</h2>
            <button className="btn btn-ghost btn-sm">View calendar</button>
          </div>
          <div className="card-body p-0">
            <div className="divide-y divide-gray-100">
              {[
                { title: 'LinkedIn: Industry insights', platform: 'LinkedIn', time: 'Tomorrow 10:00 AM', status: 'scheduled' },
                { title: 'Blog: Q4 Trends', platform: 'Website', time: 'Dec 28', status: 'draft' },
                { title: 'Twitter: Product update', platform: 'Twitter', time: 'Dec 29', status: 'approved' },
              ].map((item, index) => (
                <div key={index} className="flex items-center gap-4 p-4 hover:bg-gray-50">
                  <div className="w-10 h-10 rounded-lg flex items-center justify-center bg-gray-100">
                    <FileText className="w-5 h-5 text-gray-500" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{item.title}</p>
                    <p className="text-xs text-gray-500">{item.platform} • {item.time}</p>
                  </div>
                  <span className={`badge ${item.status === 'scheduled' ? 'badge-primary' : item.status === 'approved' ? 'badge-success' : 'badge-gray'}`}>
                    {item.status}
                  </span>
                </div>
              ))}
            </div>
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
                { label: 'Add Prospect', href: '/prospects/new', icon: Target, color: 'primary' },
                { label: 'Create Content', href: '/content/new', icon: FileText, color: 'success' },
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