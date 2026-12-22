import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../lib/api';
import { FileText, Plus, Calendar, Filter, MoreVertical, Edit, Trash2, CheckCircle, Clock, Send, Loader2, ChevronDown } from 'lucide-react';

interface ContentItem {
  id: string;
  title: string;
  content: string | null;
  content_type: 'post' | 'article' | 'video' | 'image' | 'ad';
  platform: string;
  status: 'draft' | 'approved' | 'published' | 'scheduled' | 'failed';
  scheduled_at: string | null;
  published_at: string | null;
  engagement: Record<string, any> | null;
  campaign: { name: string } | null;
  created_at: string;
}

interface Campaign {
  id: string;
  name: string;
  description: string | null;
  status: 'draft' | 'active' | 'completed' | 'archived';
  start_date: string | null;
  end_date: string | null;
}

const statusLabels: Record<string, string> = {
  draft: 'Draft',
  approved: 'Approved',
  published: 'Published',
  scheduled: 'Scheduled',
  failed: 'Failed',
};

const statusColors: Record<string, string> = {
  draft: 'badge-gray',
  approved: 'badge-success',
  published: 'badge-primary',
  scheduled: 'badge-warning',
  failed: 'badge-danger',
};

const platformIcons: Record<string, React.ComponentType<{ className?: string }>> = {
  linkedin: () => <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg>,
  twitter: () => <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M23 3a10.9 10.9 0 0 1-3.14 1.53 4.48 4.48 0 0 0-7.86 3v1A10.66 10.66 0 0 1 3 4s-4 9 5 13a11.64 11.64 0 0 1-7 2c9 5 20 0 20-11.5a4.5 4.5 0 0 0-.08-.83A7.72 7.72 0 0 0 23 3z"/></svg>,
  facebook: () => <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/></svg>,
  instagram: () => <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><circle cx="17.5" cy="6.5" r="1"/></svg>,
};

const getPlatformIcon = (platform: string) => {
  const Icon = platformIcons[platform.toLowerCase()];
  return Icon || FileText;
};

function PlatformIcon({ platform, className }: { platform: string; className?: string }) {
  const Icon = getPlatformIcon(platform);
  return <span className={className}><Icon /></span>;
}

export function ContentPage() {
  const queryClient = useQueryClient();
  const [activeView, setActiveView] = useState<'list' | 'calendar'>('list');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [platformFilter, setPlatformFilter] = useState<string>('all');
  const [showModal, setShowModal] = useState(false);
  const [editingItem, setEditingItem] = useState<ContentItem | null>(null);
  const [formData, setFormData] = useState({
    title: '',
    content: '',
    contentType: 'post' as const,
    platform: '',
    status: 'draft' as const,
    scheduledAt: '',
    campaignId: '',
  });
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);

  const { data: contentData, isLoading } = useQuery({
    queryKey: ['content', statusFilter, platformFilter],
    queryFn: () => apiClient.get<{ items: ContentItem[] }>(`/content/items?status=${statusFilter}&platform=${platformFilter}`),
  });

  const { data: campaignsData } = useQuery({
    queryKey: ['campaigns'],
    queryFn: () => apiClient.get<{ campaigns: Campaign[] }>('/content/campaigns'),
    onSuccess: (data) => setCampaigns(data.campaigns),
  });

  const createContentMutation = useMutation({
    mutationFn: (data: typeof formData) => apiClient.post('/content/items', data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['content'] });
      setShowModal(false);
      resetForm();
    },
  });

  const updateContentMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: typeof formData }) => apiClient.patch(`/content/items/${id}`, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['content'] });
      setShowModal(false);
      setEditingItem(null);
      resetForm();
    },
  });

  const approveContentMutation = useMutation({
    mutationFn: (id: string) => apiClient.post(`/content/items/${id}/approve`, {}),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['content'] });
    },
  });

  const scheduleContentMutation = useMutation({
    mutationFn: ({ id, scheduledAt }: { id: string; scheduledAt: string }) => apiClient.post(`/content/items/${id}/schedule`, { scheduledAt }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['content'] });
    },
  });

  const deleteContentMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/content/items/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['content'] });
    },
  });

  const resetForm = () => {
    setFormData({
      title: '',
      content: '',
      contentType: 'post',
      platform: '',
      status: 'draft',
      scheduledAt: '',
      campaignId: '',
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const data = {
      ...formData,
      scheduledAt: formData.scheduledAt || undefined,
      campaignId: formData.campaignId || undefined,
    };

    if (editingItem) {
      updateContentMutation.mutate({ id: editingItem.id, data });
    } else {
      createContentMutation.mutate(data);
    }
  };

  const openEditModal = (item: ContentItem) => {
    setEditingItem(item);
    setFormData({
      title: item.title,
      content: item.content || '',
      contentType: item.content_type,
      platform: item.platform,
      status: item.status,
      scheduledAt: item.scheduled_at ? item.scheduled_at.slice(0, 16) : '',
      campaignId: item.campaign?.id || '',
    });
    setShowModal(true);
  };

  const openCreateModal = () => {
    setEditingItem(null);
    resetForm();
    setShowModal(true);
  };

  const items = contentData?.items || [];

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
                    <th>Title</th>
                    <th>Type</th>
                    <th>Platform</th>
                    <th>Status</th>
                    <th>Campaign</th>
                    <th>Schedule</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {[1, 2, 3, 4, 5].map((i) => (
                    <tr key={i}>
                      <td><div className="skeleton h-4 w-3/4" /></td>
                      <td><div className="skeleton h-4 w-20" /></td>
                      <td><div className="skeleton h-4 w-24" /></td>
                      <td><div className="skeleton h-5 w-24 rounded-full" /></td>
                      <td><div className="skeleton h-4 w-1/2" /></td>
                      <td><div className="skeleton h-4 w-24" /></td>
                      <td><div className="skeleton h-8 w-24" /></td>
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
          <h1 className="page-title">Content Studio</h1>
          <p className="page-subtitle">Create, manage, and schedule your content</p>
        </div>
        <div className="flex gap-2">
          <button
            className={`btn ${activeView === 'list' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setActiveView('list')}
          >
            <FileText className="w-4 h-4 mr-2" /> List
          </button>
          <button
            className={`btn ${activeView === 'calendar' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setActiveView('calendar')}
          >
            <Calendar className="w-4 h-4 mr-2" /> Calendar
          </button>
          <button className="btn btn-primary" onClick={openCreateModal}>
            <Plus className="w-4 h-4 mr-2" /> Create
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="card mb-6">
        <div className="card-body">
          <div className="flex flex-col md:flex-row gap-4">
            <div className="relative flex-1 max-w-md">
              <Filter className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="select pl-10"
              >
                <option value="all">All Statuses</option>
                <option value="draft">Draft</option>
                <option value="approved">Approved</option>
                <option value="published">Published</option>
                <option value="scheduled">Scheduled</option>
                <option value="failed">Failed</option>
              </select>
            </div>
            <div className="relative flex-1 max-w-md">
              <Filter className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
              <select
                value={platformFilter}
                onChange={(e) => setPlatformFilter(e.target.value)}
                className="select pl-10"
              >
                <option value="all">All Platforms</option>
                <option value="linkedin">LinkedIn</option>
                <option value="twitter">Twitter/X</option>
                <option value="facebook">Facebook</option>
                <option value="instagram">Instagram</option>
                <option value="website">Website</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Content List */}
      {activeView === 'list' && (
        <div className="card">
          <div className="table-container">
            <table className="table">
              <thead>
                <tr>
                  <th>Content</th>
                  <th>Type</th>
                  <th>Platform</th>
                  <th>Status</th>
                  <th>Campaign</th>
                  <th>Schedule</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center py-12">
                      <div className="empty-state">
                        <FileText className="empty-state-icon" />
                        <h3 className="empty-state-title">No content found</h3>
                        <p className="empty-state-description">
                          {statusFilter !== 'all' || platformFilter !== 'all'
                            ? 'Try adjusting your filters'
                            : 'Create your first piece of content'}
                        </p>
                        {statusFilter === 'all' && platformFilter === 'all' && (
                          <button className="btn btn-primary mt-4" onClick={openCreateModal}>
                            <Plus className="w-4 h-4 mr-2" /> Create Content
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : (
                  items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div>
                          <p className="font-medium text-gray-900 truncate max-w-xs">{item.title}</p>
                          {item.content && (
                            <p className="text-xs text-gray-500 truncate max-w-xs">{item.content.slice(0, 100)}...</p>
                          )}
                        </div>
                      </td>
                      <td>
                        <span className="badge badge-gray capitalize">{item.content_type}</span>
                      </td>
                      <td>
                        <div className="flex items-center gap-2">
                          <PlatformIcon platform={item.platform} className="text-gray-400" />
                          <span className="text-sm text-gray-600 capitalize">{item.platform}</span>
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${statusColors[item.status]}`}>
                          {statusLabels[item.status]}
                        </span>
                      </td>
                      <td className="text-gray-500">{item.campaign?.name || '-'}</td>
                      <td className="text-gray-500 text-sm">
                        {item.scheduled_at ? new Date(item.scheduled_at).toLocaleDateString() : '-'}
                        {item.published_at && <br />}
                        {item.published_at && (
                          <span className="text-xs text-success">Published {new Date(item.published_at).toLocaleDateString()}</span>
                        )}
                      </td>
                      <td className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          {item.status === 'draft' && (
                            <button
                              className="btn btn-ghost btn-sm text-success"
                              onClick={() => approveContentMutation.mutate(item.id)}
                              title="Approve"
                            >
                              <CheckCircle className="w-4 h-4" />
                            </button>
                          )}
                          {item.status === 'approved' && (
                            <button
                              className="btn btn-ghost btn-sm"
                              onClick={() => {
                                const date = prompt('Schedule for (ISO format):', new Date(Date.now() + 86400000).toISOString().slice(0, 16));
                                if (date) scheduleContentMutation.mutate({ id: item.id, scheduledAt: date });
                              }}
                              title="Schedule"
                            >
                              <Clock className="w-4 h-4" />
                            </button>
                          )}
                          {item.status === 'scheduled' && (
                            <button
                              className="btn btn-ghost btn-sm text-primary"
                              onClick={() => {
                                // Publish now
                              }}
                              title="Publish now"
                            >
                              <Send className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            className="btn btn-ghost btn-sm"
                            onClick={() => openEditModal(item)}
                            title="Edit"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                          <button
                            className="btn btn-ghost btn-sm text-danger"
                            onClick={() => {
                              if (confirm('Delete this content?')) {
                                deleteContentMutation.mutate(item.id);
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
      )}

      {/* Calendar View */}
      {activeView === 'calendar' && (
        <div className="card">
          <div className="card-body">
            <div className="grid grid-cols-7 gap-1 mb-4">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
                <div key={day} className="text-center text-sm font-medium text-gray-500 py-2">{day}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {/* Calendar days would be rendered here */}
              <div className="col-span-7 text-center py-12 text-gray-500">
                Calendar view coming soon
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Modal */}
      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal max-w-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="text-lg font-semibold text-gray-900">
                {editingItem ? 'Edit Content' : 'Create Content'}
              </h2>
              <button className="p-2 rounded-lg hover:bg-gray-100" onClick={() => setShowModal(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="modal-body space-y-4 max-h-[80vh] overflow-y-auto">
              <div>
                <label htmlFor="title" className="label">Title *</label>
                <input
                  id="title"
                  name="title"
                  type="text"
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  className="input"
                  required
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="contentType" className="label">Content Type</label>
                  <select
                    id="contentType"
                    name="contentType"
                    value={formData.contentType}
                    onChange={(e) => setFormData({ ...formData, contentType: e.target.value as any })}
                    className="select"
                  >
                    <option value="post">Post</option>
                    <option value="article">Article</option>
                    <option value="video">Video</option>
                    <option value="image">Image</option>
                    <option value="ad">Ad</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="platform" className="label">Platform</label>
                  <select
                    id="platform"
                    name="platform"
                    value={formData.platform}
                    onChange={(e) => setFormData({ ...formData, platform: e.target.value })}
                    className="select"
                    required
                  >
                    <option value="">Select platform</option>
                    <option value="linkedin">LinkedIn</option>
                    <option value="twitter">Twitter/X</option>
                    <option value="facebook">Facebook</option>
                    <option value="instagram">Instagram</option>
                    <option value="website">Website</option>
                    <option value="blog">Blog</option>
                    <option value="email">Email</option>
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="content" className="label">Content</label>
                <textarea
                  id="content"
                  name="content"
                  value={formData.content}
                  onChange={(e) => setFormData({ ...formData, content: e.target.value })}
                  className="textarea"
                  rows={6}
                  placeholder="Write your content here..."
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="status" className="label">Status</label>
                  <select
                    id="status"
                    name="status"
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value as any })}
                    className="select"
                  >
                    <option value="draft">Draft</option>
                    <option value="approved">Approved</option>
                    <option value="published">Published</option>
                    <option value="scheduled">Scheduled</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="scheduledAt" className="label">Schedule For</label>
                  <input
                    id="scheduledAt"
                    name="scheduledAt"
                    type="datetime-local"
                    value={formData.scheduledAt}
                    onChange={(e) => setFormData({ ...formData, scheduledAt: e.target.value })}
                    className="input"
                  />
                </div>
              </div>
              {campaigns.length > 0 && (
                <div>
                  <label htmlFor="campaignId" className="label">Campaign (optional)</label>
                  <select
                    id="campaignId"
                    name="campaignId"
                    value={formData.campaignId}
                    onChange={(e) => setFormData({ ...formData, campaignId: e.target.value })}
                    className="select"
                  >
                    <option value="">None</option>
                    {campaigns.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={createContentMutation.isPending || updateContentMutation.isPending}>
                  {createContentMutation.isPending || updateContentMutation.isPending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    editingItem ? 'Save Changes' : 'Create Content'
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