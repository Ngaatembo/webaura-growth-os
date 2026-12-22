import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../hooks/useAuth';
import { apiClient } from '../lib/api';
import { Building2, Users, Mail, Phone, Globe, Save, Loader2, Plus, Edit, Trash2, Eye, EyeOff } from 'lucide-react';

interface Tenant {
  id: string;
  name: string;
  slug: string;
  business_type: string;
  industry: string;
  website: string;
  created_at: string;
}

interface BusinessProfile {
  id: string;
  name: string;
  description: string;
  industry: string;
  website: string;
  phone: string;
  address: string;
  logo_url: string;
  brand_voice: string;
  target_customers: string[];
  marketing_goals: string[];
}

interface Member {
  id: string;
  role: string;
  status: string;
  user: {
    id: string;
    email: string;
    first_name: string;
    last_name: string;
    avatar_url: string;
  };
}

export function TenantPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'overview' | 'profile' | 'members' | 'subscription'>('overview');
  const [editing, setEditing] = useState(false);
  const [profileData, setProfileData] = useState<Partial<BusinessProfile>>({});

  const { data: tenant, isLoading: tenantLoading } = useQuery({
    queryKey: ['tenant'],
    queryFn: () => apiClient.get<{ tenant: Tenant; businessProfile: BusinessProfile | null; members: Member[] }>('/tenants'),
    enabled: !!user?.tenantId,
  });

  const updateTenantMutation = useMutation({
    mutationFn: (data: Partial<Tenant>) => apiClient.patch('/tenants', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tenant'] });
      setEditing(false);
    },
  });

  const updateProfileMutation = useMutation({
    mutationFn: (data: Partial<BusinessProfile>) => apiClient.post('/tenants/business-profile', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tenant'] });
      setEditing(false);
    },
  });

  const inviteMemberMutation = useMutation({
    mutationFn: (data: { email: string; role: string }) => apiClient.post('/tenants/members', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tenant'] });
    },
  });

  const updateMemberMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: { role?: string; status?: string } }) =>
      apiClient.patch(`/tenants/members/${id}`, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tenant'] });
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/tenants/members/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tenant'] });
    },
  });

  if (tenantLoading) {
    return (
      <div className="animate-fade-in">
        <div className="page-header">
          <div className="skeleton h-8 w-1/4 mb-2" />
          <div className="skeleton h-4 w-1/2" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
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

  if (!tenant?.tenant) {
    return (
      <div className="empty-state animate-fade-in">
        <div className="empty-state-icon">
          <Building2 className="w-12 h-12" />
        </div>
        <h3 className="empty-state-title">No workspace found</h3>
      </div>
    );
  }

  const handleProfileChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    if (name === 'targetCustomers' || name === 'marketingGoals') {
      setProfileData({ ...profileData, [name]: value.split(',').map(s => s.trim()).filter(Boolean) });
    } else {
      setProfileData({ ...profileData, [name]: value });
    }
  };

  return (
    <div className="animate-fade-in">
      {/* Header */}
      <div className="page-header flex items-center justify-between">
        <div>
          <h1 className="page-title">{tenant.tenant.name}</h1>
          <p className="page-subtitle">Manage your workspace settings and team</p>
        </div>
        {editing && tenant.tenant && (
          <button
            className="btn btn-primary"
            onClick={() => {
              if (activeTab === 'profile') {
                updateProfileMutation.mutate(profileData);
              } else {
                updateTenantMutation.mutate({
                  name: tenant.tenant.name,
                  businessType: tenant.tenant.business_type,
                  industry: tenant.tenant.industry,
                  website: tenant.tenant.website,
                });
              }
            }}
            disabled={updateTenantMutation.isPending || updateProfileMutation.isPending}
          >
            {updateTenantMutation.isPending || updateProfileMutation.isPending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              'Save Changes'
            )}
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="tabs mb-6">
        {[
          { id: 'overview', label: 'Overview', icon: Building2 },
          { id: 'profile', label: 'Business Profile', icon: Globe },
          { id: 'members', label: 'Team Members', icon: Users },
          { id: 'subscription', label: 'Subscription', icon: DollarSign },
        ].map((tab) => (
          <button
            key={tab.id}
            className={`tab flex items-center gap-2 ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
          >
            <tab.icon className="w-4 h-4" />
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div className="card">
        {activeTab === 'overview' && (
          <div className="card-body">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              <div className="p-4 bg-gray-50 rounded-lg">
                <p className="text-sm font-medium text-gray-500">Workspace Name</p>
                <p className="text-lg font-semibold text-gray-900 mt-1">{tenant.tenant.name}</p>
              </div>
              <div className="p-4 bg-gray-50 rounded-lg">
                <p className="text-sm font-medium text-gray-500">URL</p>
                <p className="text-lg font-semibold text-gray-900 mt-1">app.webaura.co.zw/{tenant.tenant.slug}</p>
              </div>
              <div className="p-4 bg-gray-50 rounded-lg">
                <p className="text-sm font-medium text-gray-500">Business Type</p>
                <p className="text-lg font-semibold text-gray-900 mt-1">{tenant.tenant.business_type || 'Not set'}</p>
              </div>
              <div className="p-4 bg-gray-50 rounded-lg">
                <p className="text-sm font-medium text-gray-500">Industry</p>
                <p className="text-lg font-semibold text-gray-900 mt-1">{tenant.tenant.industry || 'Not set'}</p>
              </div>
            </div>

            <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <h3 className="text-lg font-semibold text-gray-900 mb-4">Members</h3>
                <div className="space-y-3">
                  {tenant.members?.slice(0, 5).map((member) => (
                    <div key={member.id} className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg">
                      <div className="w-8 h-8 bg-primary/10 rounded-full flex items-center justify-center">
                        <span className="text-sm font-medium text-primary">
                          {member.user.first_name?.[0]}{member.user.last_name?.[0]}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-gray-900 truncate">
                          {member.user.first_name} {member.user.last_name}
                        </p>
                        <p className="text-xs text-gray-500 truncate">{member.user.email}</p>
                      </div>
                      <span className={`badge ${member.role === 'owner' ? 'badge-primary' : member.role === 'admin' ? 'badge-success' : 'badge-gray'}`}>
                        {member.role}
                      </span>
                    </div>
                  ))}
                  {tenant.members && tenant.members.length > 5 && (
                    <p className="text-sm text-gray-500 text-center py-2">+{tenant.members.length - 5} more members</p>
                  )}
                </div>
              </div>

              <div>
                <h3 className="text-lg font-semibold text-gray-900 mb-4">Business Profile</h3>
                {tenant.businessProfile ? (
                  <div className="space-y-3">
                    {tenant.businessProfile.description && (
                      <p className="text-sm text-gray-600">{tenant.businessProfile.description}</p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {tenant.businessProfile.target_customers?.slice(0, 3).map((customer, i) => (
                        <span key={i} className="badge badge-primary">{customer}</span>
                      ))}
                      {tenant.businessProfile.target_customers && tenant.businessProfile.target_customers.length > 3 && (
                        <span className="badge badge-gray">+{tenant.businessProfile.target_customers.length - 3} more</span>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-gray-500">No business profile configured yet</p>
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'profile' && (
          <div className="card-body">
            <form onSubmit={(e) => e.preventDefault()} className="space-y-6 max-w-2xl">
              <div className="border-b border-gray-200 pb-6">
                <h3 className="text-lg font-semibold text-gray-900 mb-4">Basic Information</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="name" className="label">Business Name</label>
                    <input
                      id="name"
                      name="name"
                      type="text"
                      value={profileData.name || tenant.businessProfile?.name || ''}
                      onChange={handleProfileChange}
                      className="input"
                      disabled={!editing}
                    />
                  </div>
                  <div>
                    <label htmlFor="website" className="label">Website</label>
                    <input
                      id="website"
                      name="website"
                      type="url"
                      value={profileData.website || tenant.businessProfile?.website || ''}
                      onChange={handleProfileChange}
                      className="input"
                      placeholder="https://example.com"
                      disabled={!editing}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                  <div>
                    <label htmlFor="industry" className="label">Industry</label>
                    <input
                      id="industry"
                      name="industry"
                      type="text"
                      value={profileData.industry || tenant.businessProfile?.industry || ''}
                      onChange={handleProfileChange}
                      className="input"
                      disabled={!editing}
                    />
                  </div>
                  <div>
                    <label htmlFor="phone" className="label">Phone</label>
                    <input
                      id="phone"
                      name="phone"
                      type="tel"
                      value={profileData.phone || tenant.businessProfile?.phone || ''}
                      onChange={handleProfileChange}
                      className="input"
                      disabled={!editing}
                    />
                  </div>
                </div>
                <div className="mt-4">
                  <label htmlFor="address" className="label">Address</label>
                  <textarea
                    id="address"
                    name="address"
                    value={profileData.address || tenant.businessProfile?.address || ''}
                    onChange={handleProfileChange}
                    className="textarea"
                    rows={3}
                    disabled={!editing}
                  />
                </div>
              </div>

              <div className="border-b border-gray-200 pb-6">
                <h3 className="text-lg font-semibold text-gray-900 mb-4">Brand Identity</h3>
                <div>
                  <label htmlFor="brandVoice" className="label">Brand Voice</label>
                  <textarea
                    id="brandVoice"
                    name="brandVoice"
                    value={profileData.brandVoice || tenant.businessProfile?.brand_voice || ''}
                    onChange={handleProfileChange}
                    className="textarea"
                    rows={3}
                    placeholder="Describe your brand's tone, style, and personality..."
                    disabled={!editing}
                  />
                </div>
                <div className="mt-4">
                  <label htmlFor="logoUrl" className="label">Logo URL</label>
                  <input
                    id="logoUrl"
                    name="logoUrl"
                    type="url"
                    value={profileData.logoUrl || tenant.businessProfile?.logo_url || ''}
                    onChange={handleProfileChange}
                    className="input"
                    placeholder="https://example.com/logo.png"
                    disabled={!editing}
                  />
                </div>
              </div>

              <div>
                <h3 className="text-lg font-semibold text-gray-900 mb-4">Target Customers</h3>
                <textarea
                  name="targetCustomers"
                  value={(profileData.targetCustomers || tenant.businessProfile?.target_customers || []).join(', ')}
                  onChange={handleProfileChange}
                  className="textarea"
                  rows={3}
                  placeholder="e.g., Small business owners, Marketing managers, E-commerce founders"
                  disabled={!editing}
                />
                <p className="text-xs text-gray-500 mt-1">Comma-separated list</p>
              </div>

              <div>
                <h3 className="text-lg font-semibold text-gray-900 mb-4">Marketing Goals</h3>
                <textarea
                  name="marketingGoals"
                  value={(profileData.marketingGoals || tenant.businessProfile?.marketing_goals || []).join(', ')}
                  onChange={handleProfileChange}
                  className="textarea"
                  rows={3}
                  placeholder="e.g., Increase brand awareness, Generate 50 qualified leads/month, Improve conversion rate"
                  disabled={!editing}
                />
                <p className="text-xs text-gray-500 mt-1">Comma-separated list</p>
              </div>

              {!editing && (
                <div className="flex justify-end pt-4 border-t border-gray-200">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      setProfileData({
                        name: tenant.businessProfile?.name || '',
                        description: tenant.businessProfile?.description || '',
                        industry: tenant.businessProfile?.industry || '',
                        website: tenant.businessProfile?.website || '',
                        phone: tenant.businessProfile?.phone || '',
                        address: tenant.businessProfile?.address || '',
                        brandVoice: tenant.businessProfile?.brand_voice || '',
                        logoUrl: tenant.businessProfile?.logo_url || '',
                        targetCustomers: tenant.businessProfile?.target_customers || [],
                        marketingGoals: tenant.businessProfile?.marketing_goals || [],
                      });
                      setEditing(true);
                    }}
                  >
                    <Edit className="w-4 h-4 mr-2" />
                    Edit Profile
                  </button>
                </div>
              )}
            </form>
          </div>
        )}

        {activeTab === 'members' && (
          <div className="card-body">
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-lg font-semibold text-gray-900">Team Members</h3>
              <button
                className="btn btn-primary"
                onClick={() => {
                  const email = prompt('Enter email to invite:');
                  const role = prompt('Enter role (admin, manager, employee, approver):');
                  if (email && role) {
                    inviteMemberMutation.mutate({ email, role });
                  }
                }}
                disabled={inviteMemberMutation.isPending}
              >
                {inviteMemberMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4 mr-2" />} Invite Member
              </button>
            </div>

            <div className="table-container">
              <table className="table">
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {tenant.members?.map((member) => (
                    <tr key={member.id}>
                      <td>
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 bg-primary/10 rounded-full flex items-center justify-center">
                            <span className="text-sm font-medium text-primary">
                              {member.user.first_name?.[0]}{member.user.last_name?.[0]}
                            </span>
                          </div>
                          <div>
                            <p className="text-sm font-medium text-gray-900">
                              {member.user.first_name} {member.user.last_name}
                            </p>
                            <p className="text-xs text-gray-500">{member.user.email}</p>
                          </div>
                        </div>
                      </td>
                      <td>
                        <select
                          value={member.role}
                          onChange={(e) => updateMemberMutation.mutate({ id: member.id, data: { role: e.target.value } })}
                          className="select w-auto"
                          disabled={member.role === 'owner' || updateMemberMutation.isPending}
                        >
                          <option value="admin">Admin</option>
                          <option value="manager">Manager</option>
                          <option value="employee">Employee</option>
                          <option value="approver">Approver</option>
                        </select>
                      </td>
                      <td>
                        <span className={`badge ${member.status === 'active' ? 'badge-success' : 'badge-gray'}`}>
                          {member.status}
                        </span>
                      </td>
                      <td className="text-right">
                        {member.user.id !== user?.id && (
                          <button
                            className="btn btn-ghost btn-sm text-danger"
                            onClick={() => {
                              if (confirm('Remove this member?')) {
                                removeMemberMutation.mutate(member.id);
                              }
                            }}
                            disabled={removeMemberMutation.isPending}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'subscription' && (
          <div className="card-body">
            <div className="text-center py-12">
              <DollarSign className="w-16 h-16 text-gray-300 mx-auto mb-4" />
              <h3 className="text-lg font-semibold text-gray-900 mb-2">Subscription Management</h3>
              <p className="text-gray-500 mb-6">Subscription plans and billing management coming soon.</p>
              <button className="btn btn-primary">View Plans</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}