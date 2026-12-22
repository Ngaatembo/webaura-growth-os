import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../lib/api';
import { Target, Plus, Search, Filter, MoreVertical, Edit, Trash2, Mail, Phone, MessageSquare, Loader2, ChevronDown } from 'lucide-react';

interface Prospect {
  id: string;
  name: string;
  company: string | null;
  website: string | null;
  industry: string | null;
  source: string | null;
  status: 'new' | 'contacted' | 'qualified' | 'not_interested' | 'customer';
  lead_score: number;
  estimated_value: number | null;
  notes: string | null;
  contacts: Contact[];
  created_at: string;
}

interface Contact {
  id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  position: string | null;
}

const statusLabels: Record<string, string> = {
  new: 'New',
  contacted: 'Contacted',
  qualified: 'Qualified',
  not_interested: 'Not Interested',
  customer: 'Customer',
};

const statusColors: Record<string, string> = {
  new: 'badge-primary',
  contacted: 'badge-warning',
  qualified: 'badge-success',
  not_interested: 'badge-gray',
  customer: 'badge-primary',
};

export function ProspectsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [showModal, setShowModal] = useState(false);
  const [editingProspect, setEditingProspect] = useState<Prospect | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    company: '',
    website: '',
    industry: '',
    source: '',
    status: 'new',
    leadScore: 0,
    estimatedValue: '',
    notes: '',
  });

  const { data, isLoading } = useQuery({
    queryKey: ['prospects', search, statusFilter],
    queryFn: () => apiClient.get<{ prospects: Prospect[] }>(`/prospects?search=${search}&status=${statusFilter}`),
  });

  const createProspectMutation = useMutation({
    mutationFn: (data: typeof formData) => apiClient.post('/prospects', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['prospects'] });
      setShowModal(false);
      resetForm();
    },
  });

  const updateProspectMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: typeof formData }) => apiClient.patch(`/prospects/${id}`, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['prospects'] });
      setShowModal(false);
      setEditingProspect(null);
      resetForm();
    },
  });

  const deleteProspectMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/prospects/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['prospects'] });
    },
  });

  const resetForm = () => {
    setFormData({
      name: '',
      company: '',
      website: '',
      industry: '',
      source: '',
      status: 'new',
      leadScore: 0,
      estimatedValue: '',
      notes: '',
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const data = {
      ...formData,
      leadScore: formData.leadScore,
      estimatedValue: formData.estimatedValue ? parseFloat(formData.estimatedValue) : null,
    };

    if (editingProspect) {
      updateProspectMutation.mutate({ id: editingProspect.id, data });
    } else {
      createProspectMutation.mutate(data);
    }
  };

  const openEditModal = (prospect: Prospect) => {
    setEditingProspect(prospect);
    setFormData({
      name: prospect.name,
      company: prospect.company || '',
      website: prospect.website || '',
      industry: prospect.industry || '',
      source: prospect.source || '',
      status: prospect.status,
      leadScore: prospect.lead_score,
      estimatedValue: prospect.estimated_value?.toString() || '',
      notes: prospect.notes || '',
    });
    setShowModal(true);
  };

  const openCreateModal = () => {
    setEditingProspect(null);
    resetForm();
    setShowModal(true);
  };

  const prospects = data?.prospects || [];

  const filteredProspects = prospects.filter((p) => {
    if (statusFilter !== 'all' && p.status !== statusFilter) return false;
    if (search) {
      const searchLower = search.toLowerCase();
      return (
        p.name.toLowerCase().includes(searchLower) ||
        p.company?.toLowerCase().includes(searchLower) ||
        p.industry?.toLowerCase().includes(searchLower)
      );
    }
    return true;
  });

  if (isLoading) {
    return (
      <div className="animate-fade-in">
        <div className="page-header">
          <div className="skeleton h-8 w-1/4 mb-2" />
          <div className="skeleton h-4 w-1/2" />
        </div>
        <div className="card">
          <div className="card-body">
            <div className="table-container">
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Company</th>
                    <th>Status</th>
                    <th>Score</th>
                    <th>Value</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {[1, 2, 3, 4, 5].map((i) => (
                    <tr key={i}>
                      <td><div className="skeleton h-4 w-3/4" /></td>
                      <td><div className="skeleton h-4 w-1/2" /></td>
                      <td><div className="skeleton h-5 w-20 rounded-full" /></td>
                      <td><div className="skeleton h-4 w-12" /></td>
                      <td><div className="skeleton h-4 w-20" /></td>
                      <td><div className="skeleton h-8 w-20" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="animate-fade-in">
      {/* Header */}
      <div className="page-header flex items-center justify-between">
        <div>
          <h1 className="page-title">Prospects</h1>
          <p className="page-subtitle">Manage your sales pipeline and prospects</p>
        </div>
        <button className="btn btn-primary" onClick={openCreateModal}>
          <Plus className="w-4 h-4 mr-2" /> Add Prospect
        </button>
      </div>

      {/* Search & Filter */}
      <div className="card mb-6">
        <div className="card-body">
          <div className="flex flex-col md:flex-row gap-4">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
              <input
                type="text"
                placeholder="Search prospects..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="input pl-10"
              />
            </div>
            <div className="flex items-center gap-2">
              <Filter className="w-5 h-5 text-gray-400" />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="select w-auto"
              >
                <option value="all">All Statuses</option>
                <option value="new">New</option>
                <option value="contacted">Contacted</option>
                <option value="qualified">Qualified</option>
                <option value="not_interested">Not Interested</option>
                <option value="customer">Customer</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Prospects Table */}
      <div className="card">
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>Prospect</th>
                <th>Company</th>
                <th>Industry</th>
                <th>Status</th>
                <th>Score</th>
                <th>Est. Value</th>
                <th>Source</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredProspects.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-12">
                    <div className="empty-state">
                      <Target className="empty-state-icon" />
                      <h3 className="empty-state-title">No prospects found</h3>
                      <p className="empty-state-description">
                        {search || statusFilter !== 'all'
                          ? 'Try adjusting your search or filters'
                          : 'Add your first prospect to get started'}
                      </p>
                      {(!search && statusFilter === 'all') && (
                        <button className="btn btn-primary mt-4" onClick={openCreateModal}>
                          <Plus className="w-4 h-4 mr-2" /> Add Prospect
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                filteredProspects.map((prospect) => (
                  <tr key={prospect.id}>
                    <td>
                      <div>
                        <p className="font-medium text-gray-900">{prospect.name}</p>
                        {prospect.contacts?.length && (
                          <p className="text-xs text-gray-500">
                            {prospect.contacts.length} contact{prospect.contacts.length > 1 ? 's' : ''}
                          </p>
                        )}
                      </div>
                    </td>
                    <td className="text-gray-600">{prospect.company || '-'}</td>
                    <td className="text-gray-600">{prospect.industry || '-'}</td>
                    <td>
                      <span className={`badge ${statusColors[prospect.status]}`}>
                        {statusLabels[prospect.status]}
                      </span>
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-gray-900">{prospect.lead_score}</span>
                        <div className="w-24 h-2 bg-gray-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-primary rounded-full"
                            style={{ width: `${prospect.lead_score}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="font-medium text-gray-900">
                      {prospect.estimated_value ? `$${prospect.estimated_value.toLocaleString()}` : '-'}
                    </td>
                    <td className="text-gray-500 text-sm">{prospect.source || '-'}</td>
                    <td className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          className="btn btn-ghost btn-sm"
                          onClick={() => openEditModal(prospect)}
                          title="Edit"
                        >
                          <Edit className="w-4 h-4" />
                        </button>
                        <button
                          className="btn btn-ghost btn-sm text-danger"
                          onClick={() => {
                            if (confirm('Delete this prospect?')) {
                              deleteProspectMutation.mutate(prospect.id);
                            }
                          }}
                          title="Delete"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Modal */}
      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal max-w-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="text-lg font-semibold text-gray-900">
                {editingProspect ? 'Edit Prospect' : 'Add Prospect'}
              </h2>
              <button className="p-2 rounded-lg hover:bg-gray-100" onClick={() => setShowModal(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="modal-body space-y-4 max-h-[70vh] overflow-y-auto">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="name" className="label">Name *</label>
                  <input
                    id="name"
                    name="name"
                    type="text"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="input"
                    required
                  />
                </div>
                <div>
                  <label htmlFor="company" className="label">Company</label>
                  <input
                    id="company"
                    name="company"
                    type="text"
                    value={formData.company}
                    onChange={(e) => setFormData({ ...formData, company: e.target.value })}
                    className="input"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="website" className="label">Website</label>
                  <input
                    id="website"
                    name="website"
                    type="url"
                    value={formData.website}
                    onChange={(e) => setFormData({ ...formData, website: e.target.value })}
                    className="input"
                    placeholder="https://example.com"
                  />
                </div>
                <div>
                  <label htmlFor="industry" className="label">Industry</label>
                  <input
                    id="industry"
                    name="industry"
                    type="text"
                    value={formData.industry}
                    onChange={(e) => setFormData({ ...formData, industry: e.target.value })}
                    className="input"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="source" className="label">Source</label>
                  <input
                    id="source"
                    name="source"
                    type="text"
                    value={formData.source}
                    onChange={(e) => setFormData({ ...formData, source: e.target.value })}
                    className="input"
                    placeholder="e.g., LinkedIn, Referral, Website"
                  />
                </div>
                <div>
                  <label htmlFor="status" className="label">Status</label>
                  <select
                    id="status"
                    name="status"
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                    className="select"
                  >
                    <option value="new">New</option>
                    <option value="contacted">Contacted</option>
                    <option value="qualified">Qualified</option>
                    <option value="not_interested">Not Interested</option>
                    <option value="customer">Customer</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="leadScore" className="label">Lead Score</label>
                  <input
                    id="leadScore"
                    name="leadScore"
                    type="number"
                    min="0"
                    max="100"
                    value={formData.leadScore}
                    onChange={(e) => setFormData({ ...formData, leadScore: parseInt(e.target.value) || 0 })}
                    className="input"
                  />
                </div>
                <div>
                  <label htmlFor="estimatedValue" className="label">Estimated Value ($)</label>
                  <input
                    id="estimatedValue"
                    name="estimatedValue"
                    type="number"
                    min="0"
                    step="0.01"
                    value={formData.estimatedValue}
                    onChange={(e) => setFormData({ ...formData, estimatedValue: e.target.value })}
                    className="input"
                    placeholder="0.00"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="notes" className="label">Notes</label>
                <textarea
                  id="notes"
                  name="notes"
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  className="textarea"
                  rows={3}
                  placeholder="Additional notes about this prospect..."
                />
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={createProspectMutation.isPending || updateProspectMutation.isPending}>
                  {createProspectMutation.isPending || updateProspectMutation.isPending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    editingProspect ? 'Save Changes' : 'Add Prospect'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}