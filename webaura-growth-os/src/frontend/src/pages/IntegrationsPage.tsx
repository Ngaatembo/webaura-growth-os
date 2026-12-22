import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../lib/api';
import { Link2, Plus, Trash2, CheckCircle, XCircle, AlertCircle, Loader2, ExternalLink, RefreshCw } from 'lucide-react';

interface Integration {
  id: string;
  provider: string;
  provider_type: string;
  name: string;
  status: 'connected' | 'disconnected' | 'error';
  config: Record<string, any>;
  last_sync_at: string | null;
  connected_accounts: ConnectedAccount[];
}

interface ConnectedAccount {
  id: string;
  provider: string;
  account_id: string;
  account_name: string;
  account_email: string | null;
  metadata: Record<string, any>;
}

const providerIcons: Record<string, React.ComponentType<{ className?: string }>> = {
  facebook: () => <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/></svg>,
  instagram: () => <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><circle cx="17.5" cy="6.5" r="1"/></svg>,
  google: () => <svg className="w-5 h-5" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>,
  linkedin: () => <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg>,
  tiktok: () => <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M12.54 2.34a10.46 10.46 0 0 1 7.03 3.03A10.45 10.45 0 0 1 22.68 12a10.46 10.46 0 0 1-3.12 6.71A10.47 10.47 0 0 1 12.54 21.7a10.47 10.47 0 0 1-6.72-3.11 10.46 10.46 0 0 1-3.11-6.72 10.45 10.45 0 0 1 3.11-6.7A10.47 10.47 0 0 1 12.54 2.34Zm-1.17 11.02v5.05h1.92v-5.05h4.5v-2.03h-4.5V8.73c0-1.71.48-2.77 2.1-2.77 1.1 0 1.97.05 2.12.1v2.27h-1.5c-1.23 0-1.64.79-1.64 1.58v1.84h-2.03Z"/></svg>,
  twitter: () => <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M23 3a10.9 10.9 0 0 1-3.14 1.53 4.48 4.48 0 0 0-7.86 3v1A10.66 10.66 0 0 1 3 4s-4 9 5 13a11.64 11.64 0 0 1-7 2c9 5 20 0 20-11.5a4.5 4.5 0 0 0-.08-.83A7.72 7.72 0 0 0 23 3z"/></svg>,
};

const getProviderIcon = (provider: string) => {
  const Icon = providerIcons[provider.toLowerCase()];
  return Icon || Link2;
};

const getStatusBadge = (status: string) => {
  switch (status) {
    case 'connected':
      return <span className="badge badge-success flex items-center gap-1"><CheckCircle className="w-3 h-3" /> Connected</span>;
    case 'disconnected':
      return <span className="badge badge-gray flex items-center gap-1"><XCircle className="w-3 h-3" /> Disconnected</span>;
    case 'error':
      return <span className="badge badge-danger flex items-center gap-1"><AlertCircle className="w-3 h-3" /> Error</span>;
    default:
      return <span className="badge badge-gray">{status}</span>;
  }
};

export function IntegrationsPage() {
  const queryClient = useQueryClient();
  const [showModal, setShowModal] = useState(false);
  const [selectedIntegration, setSelectedIntegration] = useState<Integration | null>(null);
  const [newIntegration, setNewIntegration] = useState({
    provider: '',
    providerType: 'social',
    name: '',
    config: {},
  });

  const { data, isLoading } = useQuery({
    queryKey: ['integrations'],
    queryFn: () => apiClient.get<{ integrations: Integration[] }>('/integrations'),
  });

  const createIntegrationMutation = useMutation({
    mutationFn: (data: typeof newIntegration) => apiClient.post('/integrations', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['integrations'] });
      setShowModal(false);
      setNewIntegration({ provider: '', providerType: 'social', name: '', config: {} });
    },
  });

  const deleteIntegrationMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/integrations/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['integrations'] });
    },
  });

  const syncIntegrationMutation = useMutation({
    mutationFn: (id: string) => apiClient.post(`/integrations/${id}/sync`, {}),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['integrations'] });
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    createIntegrationMutation.mutate(newIntegration);
  };

  if (isLoading) {
    return (
      <div className="animate-fade-in">
        <div className="page-header">
          <div className="skeleton h-8 w-1/4 mb-2" />
          <div className="skeleton h-4 w-1/2" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((i) => (
            <div key={i} className="card">
              <div className="card-body">
                <div className="skeleton h-4 w-1/4 mb-2" />
                <div className="skeleton h-8 w-1/2" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const integrations = data?.integrations || [];

  return (
    <div className="animate-fade-in">
      {/* Header */}
      <div className="page-header flex items-center justify-between">
        <div>
          <h1 className="page-title">Integrations</h1>
          <p className="page-subtitle">Connect your accounts and manage integrations</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowModal(true)}>
          <Plus className="w-4 h-4 mr-2" /> Add Integration
        </button>
      </div>

      {/* Integrations Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {integrations.map((integration) => {
          const ProviderIcon = getProviderIcon(integration.provider);
          return (
            <div key={integration.id} className="card hover:shadow-md transition-shadow">
              <div className="card-header flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-primary/10 rounded-lg flex items-center justify-center">
                    <ProviderIcon className="text-primary" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-gray-900">{integration.name}</h3>
                    <p className="text-sm text-gray-500 capitalize">{integration.provider_type}</p>
                  </div>
                </div>
                {getStatusBadge(integration.status)}
              </div>
              <div className="card-body">
                <div className="space-y-3">
                  {integration.connected_accounts?.map((account) => (
                    <div key={account.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 bg-gray-200 rounded-full flex items-center justify-center">
                          <span className="text-sm font-medium text-gray-600">
                            {account.account_name?.[0]?.toUpperCase()}
                          </span>
                        </div>
                        <div>
                          <p className="text-sm font-medium text-gray-900">{account.account_name}</p>
                          {account.account_email && (
                            <p className="text-xs text-gray-500">{account.account_email}</p>
                          )}
                        </div>
                      </div>
                      <button
                        className="btn btn-ghost btn-sm text-danger"
                        onClick={() => {
                          // Delete account
                        }}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                  {(!integration.connected_accounts || integration.connected_accounts.length === 0) && (
                    <p className="text-sm text-gray-500 text-center py-4">No accounts connected</p>
                  )}
                </div>
              </div>
              <div className="card-footer flex items-center justify-between">
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => syncIntegrationMutation.mutate(integration.id)}
                  disabled={syncIntegrationMutation.isPending}
                >
                  {syncIntegrationMutation.isPending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <RefreshCw className="w-4 h-4 mr-2" />
                      Sync
                    </>
                  )}
                </button>
                <button
                  className="btn btn-ghost btn-sm text-danger"
                  onClick={() => {
                    if (confirm('Delete this integration?')) {
                      deleteIntegrationMutation.mutate(integration.id);
                    }
                  }}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}

        {/* Add Integration Card */}
        <div className="card border-dashed border-gray-300 hover:border-primary/50 transition-colors">
          <button
            className="card-body flex flex-col items-center justify-center h-full py-12 text-center"
            onClick={() => setShowModal(true)}
          >
            <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mb-4">
              <Plus className="w-8 h-8 text-gray-400" />
            </div>
            <h3 className="font-semibold text-gray-900">Add Integration</h3>
            <p className="text-sm text-gray-500 mt-1">Connect a new account</p>
          </button>
        </div>
      </div>

      {/* Add Integration Modal */}
      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="text-lg font-semibold text-gray-900">Add Integration</h2>
              <button className="p-2 rounded-lg hover:bg-gray-100" onClick={() => setShowModal(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="modal-body space-y-4">
              <div>
                <label className="label">Provider</label>
                <select
                  value={newIntegration.provider}
                  onChange={(e) => setNewIntegration({ ...newIntegration, provider: e.target.value })}
                  className="select"
                  required
                >
                  <option value="">Select provider</option>
                  <option value="facebook">Facebook</option>
                  <option value="instagram">Instagram</option>
                  <option value="linkedin">LinkedIn</option>
                  <option value="twitter">Twitter/X</option>
                  <option value="tiktok">TikTok</option>
                  <option value="google">Google Analytics</option>
                  <option value="google_ads">Google Ads</option>
                  <option value="meta_ads">Meta Ads</option>
                  <option value="shopify">Shopify</option>
                  <option value="wordpress">WordPress</option>
                </select>
              </div>
              <div>
                <label className="label">Integration Type</label>
                <select
                  value={newIntegration.providerType}
                  onChange={(e) => setNewIntegration({ ...newIntegration, providerType: e.target.value })}
                  className="select"
                >
                  <option value="social">Social Media</option>
                  <option value="advertising">Advertising</option>
                  <option value="analytics">Analytics</option>
                  <option value="crm">CRM</option>
                  <option value="ecommerce">E-commerce</option>
                  <option value="cms">CMS</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <label htmlFor="name" className="label">Name</label>
                <input
                  id="name"
                  name="name"
                  type="text"
                  value={newIntegration.name}
                  onChange={(e) => setNewIntegration({ ...newIntegration, name: e.target.value })}
                  className="input"
                  placeholder="My Facebook Account"
                  required
                />
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={createIntegrationMutation.isPending}>
                  {createIntegrationMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Add Integration'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}