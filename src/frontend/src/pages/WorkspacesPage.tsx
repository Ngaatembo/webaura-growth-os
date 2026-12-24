import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { apiClient } from '../lib/api';

const toAddress = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');

// Also shown in place of any workspace page while no workspace is open.
export function WorkspacesPage() {
  const { user, switchTenant, acceptInvitation, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [editedAddress, setEditedAddress] = useState<string | null>(null);
  const address = editedAddress ?? toAddress(name);
  const openDashboard = () => navigate('/');

  const create = useMutation({
    mutationFn: async () => {
      const { tenant } = await apiClient.post<{ tenant: { id: string } }>('/tenants', { name: name.trim(), slug: address });
      try {
        await switchTenant(tenant.id);
      } catch (error) {
        // It exists by now: list it instead of inviting a second attempt.
        await refreshUser();
        throw error;
      }
    },
    onSuccess: openDashboard,
  });
  const open = useMutation({ mutationFn: switchTenant, onSuccess: openDashboard });
  const accept = useMutation({ mutationFn: acceptInvitation, onSuccess: openDashboard });
  const busy = create.isPending || open.isPending || accept.isPending;

  if (!user) return null;
  const nothing = !user.memberships.length && !user.invitations.length;

  return (
    <div className="animate-fade-in max-w-2xl">
      <div className="page-header">
        <h1 className="page-title">Workspaces</h1>
        <p className="page-subtitle">Each workspace is one business, with its own data and team</p>
      </div>

      {!nothing && (
        <ul className="card divide-y divide-gray-200 mb-6">
          {user.invitations.map((invitation) => (
            <li key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="font-medium text-gray-900">{invitation.tenantName}</p>
                <p className="text-sm text-gray-500">You are invited as {invitation.role}</p>
              </div>
              <button className="btn btn-primary" disabled={busy} onClick={() => accept.mutate(invitation.id)}>Accept invitation</button>
            </li>
          ))}
          {user.memberships.map((membership) => (
            <li key={membership.tenantId} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="font-medium text-gray-900">{membership.tenantName}</p>
                <p className="text-sm text-gray-500">Your role: {membership.role}</p>
              </div>
              {membership.tenantId === user.tenantId ? (
                <span className="badge-success">Open now</span>
              ) : (
                <button className="btn btn-secondary" disabled={busy} onClick={() => open.mutate(membership.tenantId)}>Open</button>
              )}
            </li>
          ))}
        </ul>
      )}

      {user.isPlatformAdmin ? (
        <form className="card" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
          <div className="card-header"><h2 className="font-semibold text-gray-900">Create a workspace</h2></div>
          <div className="card-body space-y-4">
            <div>
              <label className="label" htmlFor="workspace-name">Business name</label>
              <input id="workspace-name" className="input" required maxLength={255} placeholder="KwikQuote" value={name} onChange={(event) => setName(event.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="workspace-address">Short name</label>
              <input id="workspace-address" className="input" required minLength={2} maxLength={60} pattern="[a-z0-9][a-z0-9\-]*" title="Small letters, numbers and dashes" value={address} onChange={(event) => setEditedAddress(event.target.value.toLowerCase())} aria-describedby="workspace-address-help" />
              <p id="workspace-address-help" className="text-xs text-gray-500 mt-1">Small letters, numbers and dashes. No two workspaces can share one.</p>
            </div>
            <p className="text-sm text-gray-500">You become its owner.</p>
            <button className="btn btn-primary" disabled={busy}>
              {create.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Create workspace'}
            </button>
          </div>
        </form>
      ) : (
        nothing && (
          <div className="card"><div className="card-body text-gray-600">
            <p>You are not in a workspace yet. Ask its owner or admin to invite <strong>{user.email}</strong>, then check again.</p>
            <button className="btn btn-secondary mt-4" onClick={() => refreshUser()}>Check again</button>
          </div></div>
        )
      )}
    </div>
  );
}
