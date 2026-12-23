import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Loader2, Mail, MessageCircle, Pencil, RefreshCw, X } from 'lucide-react';
import { apiClient } from '../lib/api';
import { useAuth } from '../hooks/useAuth';

type Channel = 'whatsapp' | 'email';

interface Contact {
  id: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  email: string | null;
  whatsapp_opt_in_at: string | null;
  email_opt_in_at: string | null;
  do_not_contact_at: string | null;
}

type Status = 'DRAFT' | 'CHECKING' | 'VERIFIED' | 'APPROVED' | 'EXECUTED' | 'CONFIRMED' | 'REJECTED' | 'NEEDS_REVIEW' | 'FAILED';

interface Operation {
  id: string;
  type: string;
  status: Status;
  payload: { to: string; first_name: string; text: string; subject?: string; sender?: { name: string; email: string; address: string } | null };
  payload_hash: string;
  checks_passed: number;
  provider_ref: string | null;
  error: string | null;
  verification: {
    checks: { name: string; passed: boolean; detail?: string }[];
    review: { status: string; issues: string[] } | null;
  } | null;
  created_at: string;
}

interface Run {
  id: string;
  kind: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  error_message: string | null;
}

const LABELS: Record<Status, [string, string]> = {
  DRAFT: ['Waiting for checks', 'badge-gray'],
  CHECKING: ['Checking', 'badge-gray'],
  VERIFIED: ['Ready to approve', 'badge-warning'],
  APPROVED: ['Sending', 'badge-primary'],
  EXECUTED: ['Sent, not yet delivered', 'badge-primary'],
  CONFIRMED: ['Delivered', 'badge-success'],
  REJECTED: ['Rejected', 'badge-gray'],
  NEEDS_REVIEW: ['Needs review', 'badge-warning'],
  FAILED: ['Failed', 'badge-danger'],
};
const MOVING: Status[] = ['DRAFT', 'CHECKING', 'APPROVED', 'EXECUTED'];

// Why this contact cannot be reached on this channel, or null if they can.
const blocked = (contact: Contact, channel: Channel) => {
  const [address, consent] = channel === 'email' ? [contact.email, contact.email_opt_in_at] : [contact.phone, contact.whatsapp_opt_in_at];
  if (contact.do_not_contact_at) return 'opted out';
  if (!address) return channel === 'email' ? 'no email' : 'no phone';
  return consent ? null : 'no consent';
};
const NOBODY = { firstName: '', lastName: '', address: '', source: '' };

export function OutreachPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const mayApprove = ['owner', 'admin', 'manager', 'approver'].includes(user?.role ?? '');
  const mayWrite = ['owner', 'admin', 'manager', 'employee'].includes(user?.role ?? '');

  const [draft, setDraft] = useState({ contactId: '', goal: '' });
  const [channel, setChannel] = useState<Channel>('whatsapp');
  const isEmail = channel === 'email';
  const [person, setPerson] = useState(NOBODY);

  const contacts = useQuery({ queryKey: ['contacts'], queryFn: () => apiClient.get<{ contacts: Contact[] }>('/prospects/contacts?limit=100') }).data?.contacts ?? [];
  const runs = useQuery({
    queryKey: ['agent-runs'],
    queryFn: () => apiClient.get<{ runs: Run[] }>('/agents/runs'),
    refetchInterval: 3000,
  }).data?.runs.filter((run) => run.kind === 'outreach') ?? [];
  const drafting = runs.some((run) => run.status === 'pending' || run.status === 'running');
  const operations = useQuery({
    queryKey: ['operations'],
    queryFn: () => apiClient.get<{ operations: Operation[] }>('/operations'),
    refetchInterval: (query) => (drafting || query.state.data?.operations.some((operation) => MOVING.includes(operation.status)) ? 3000 : 5000),
  });

  const createDraft = useMutation({
    mutationFn: () => apiClient.post('/outreach/drafts', { ...draft, channel }),
    onSuccess: () => {
      setDraft({ contactId: '', goal: '' });
      queryClient.invalidateQueries({ queryKey: ['agent-runs'] });
    },
  });

  const addContact = useMutation({
    mutationFn: async () => {
      const { address, source, ...names } = person;
      const { contact } = await apiClient.post<{ contact: Contact }>('/prospects/contacts', { ...names, [isEmail ? 'email' : 'phone']: address });
      await apiClient.post(`/prospects/contacts/${contact.id}/consent`, { [isEmail ? 'emailOptIn' : 'whatsappOptIn']: true, source });
      return contact;
    },
    onSuccess: (contact) => {
      setPerson(NOBODY);
      setDraft((current) => ({ ...current, contactId: contact.id }));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['contacts'] }),
  });

  const act = useMutation({
    mutationFn: ({ id, action, body }: { id: string; action: string; body: object }) => apiClient.post(`/operations/${id}/${action}`, body),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['operations'] }),
  });

  const lastFailed = runs[0]?.status === 'failed' ? runs[0] : null;

  return (
    <div className="animate-fade-in">
      <div className="page-header">
        <h1 className="page-title">Outreach</h1>
        <p className="page-subtitle">AI drafts a message, it is checked, you approve it, then it is sent once.</p>
      </div>

      {mayWrite && (
        <div className="flex gap-2 mb-4" role="group" aria-label="Channel">
          {(['whatsapp', 'email'] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={channel === option}
              className={`btn btn-sm ${channel === option ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => { setChannel(option); setDraft({ ...draft, contactId: '' }); setPerson({ ...person, address: '' }); }}
            >
              {option === 'email' ? <><Mail className="w-4 h-4 mr-2" /> Email</> : <><MessageCircle className="w-4 h-4 mr-2" /> WhatsApp</>}
            </button>
          ))}
        </div>
      )}

      {mayWrite && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
          <form className="card" onSubmit={(event) => { event.preventDefault(); createDraft.mutate(); }}>
            <div className="card-header"><h2 className="font-semibold text-gray-900">New message</h2></div>
            <div className="card-body space-y-4">
              <div>
                <label className="label" htmlFor="contact">Contact</label>
                <select id="contact" className="select" required value={draft.contactId} onChange={(event) => setDraft({ ...draft, contactId: event.target.value })}>
                  <option value="">Choose a contact</option>
                  {contacts.map((contact) => {
                    const reason = blocked(contact, channel);
                    return (
                      <option key={contact.id} value={contact.id} disabled={reason !== null}>
                        {contact.first_name} {contact.last_name} {reason ? `(${reason})` : isEmail ? contact.email : contact.phone}
                      </option>
                    );
                  })}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="goal">What should this message achieve?</label>
                <textarea id="goal" className="textarea" rows={3} required maxLength={2000} value={draft.goal} onChange={(event) => setDraft({ ...draft, goal: event.target.value })} placeholder="Offer a 15-minute KwikQuote demo this week" />
                <p className="text-xs text-gray-500 mt-1">Include any price, date or link the message may use. Anything not given here or in your business profile is blocked.</p>
              </div>
              <button className="btn btn-primary" disabled={createDraft.isPending || drafting}>
                {createDraft.isPending || drafting ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Drafting</> : 'Draft message'}
              </button>
              {lastFailed && <p className="text-sm text-danger">The last draft failed: {lastFailed.error_message}</p>}
            </div>
          </form>

          <form className="card" onSubmit={(event) => { event.preventDefault(); addContact.mutate(); }}>
            <div className="card-header"><h2 className="font-semibold text-gray-900">Add a contact who agreed to {isEmail ? 'email' : 'WhatsApp'}</h2></div>
            <div className="card-body space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="label" htmlFor="first">First name</label>
                  <input id="first" className="input" required value={person.firstName} onChange={(event) => setPerson({ ...person, firstName: event.target.value })} />
                </div>
                <div>
                  <label className="label" htmlFor="last">Last name</label>
                  <input id="last" className="input" required value={person.lastName} onChange={(event) => setPerson({ ...person, lastName: event.target.value })} />
                </div>
              </div>
              <div>
                <label className="label" htmlFor="address">{isEmail ? 'Email address' : 'WhatsApp number, with country code'}</label>
                <input id="address" className="input" required type={isEmail ? 'email' : 'tel'} placeholder={isEmail ? 'name@company.com' : '+263771234567'} value={person.address} onChange={(event) => setPerson({ ...person, address: event.target.value })} />
              </div>
              <div>
                <label className="label" htmlFor="source">How and when did they agree?</label>
                <input id="source" className="input" required placeholder="Website form, 12 December" value={person.source} onChange={(event) => setPerson({ ...person, source: event.target.value })} />
              </div>
              <button className="btn btn-secondary" disabled={addContact.isPending}>Add contact</button>
            </div>
          </form>
        </div>
      )}

      <div className="space-y-4">
        {operations.data?.operations.map((operation) => (
          <OperationCard key={operation.id} operation={operation} mayApprove={mayApprove} mayWrite={mayWrite} busy={act.isPending} act={(action, body) => act.mutate({ id: operation.id, action, body })} />
        ))}
        {operations.data?.operations.length === 0 && (
          <div className="empty-state">
            <MessageCircle className="empty-state-icon" />
            <h3 className="empty-state-title">No messages yet</h3>
            <p className="empty-state-description">Draft one above. Nothing is sent until someone approves it.</p>
          </div>
        )}
      </div>
    </div>
  );
}

function OperationCard({ operation, mayApprove, mayWrite, busy, act }: { operation: Operation; mayApprove: boolean; mayWrite: boolean; busy: boolean; act: (action: string, body: object) => void }) {
  const [editing, setEditing] = useState<{ subject?: string; text: string } | null>(null);
  const { status, verification, payload } = operation;
  const isEmail = operation.type === 'email.send_message';
  const [label, badge] = LABELS[status];
  const failed = verification?.checks.filter((check) => !check.passed) ?? [];
  const review = verification?.review;
  const editable = mayWrite && !operation.provider_ref && ['VERIFIED', 'NEEDS_REVIEW', 'FAILED'].includes(status);

  const resolve = () => {
    const note = prompt('Why is this message fine to send? This is kept in the audit trail.');
    if (note?.trim()) act('resolve', { note });
  };

  return (
    <div className="card">
      <div className="card-header flex items-center justify-between">
        <div>
          <p className="font-medium text-gray-900">{operation.payload.first_name} <span className="text-gray-500">{operation.payload.to}</span></p>
          <p className="text-xs text-gray-500">{isEmail ? 'Email' : 'WhatsApp'}, {new Date(operation.created_at).toLocaleString()}</p>
        </div>
        <span className={`badge ${badge}`}>{label}</span>
      </div>
      <div className="card-body space-y-3">
        {editing === null ? (
          <>
            {isEmail && <p className="font-medium text-gray-900">{payload.subject}</p>}
            <p className="text-gray-900 whitespace-pre-wrap">{payload.text}</p>
            {payload.sender && <p className="text-xs text-gray-500">From {payload.sender.name} &lt;{payload.sender.email}&gt;. A footer adds {payload.sender.address} and an unsubscribe link.</p>}
          </>
        ) : (
          <>
            {isEmail && <input aria-label="Subject" className="input" maxLength={120} value={editing.subject} onChange={(event) => setEditing({ ...editing, subject: event.target.value })} />}
            <textarea aria-label="Message" className="textarea" rows={isEmail ? 8 : 4} value={editing.text} onChange={(event) => setEditing({ ...editing, text: event.target.value })} />
          </>
        )}
        {operation.error && <p className="text-sm text-danger">{operation.error}</p>}
        {status === 'NEEDS_REVIEW' && (
          <ul className="text-sm text-gray-700 list-disc pl-5">
            {failed.map((check) => <li key={check.name}>{check.detail ?? check.name}</li>)}
            {review && review.status !== 'pass' && (
              <li>{review.status === 'unavailable' ? 'No independent reviewer was available' : 'The independent reviewer raised a concern'}{review.issues.length ? `: ${review.issues.join('; ')}` : ''}</li>
            )}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          {editing !== null ? (
            <>
              <button className="btn btn-primary btn-sm" disabled={busy || !editing.text.trim() || (isEmail && !editing.subject?.trim())} onClick={() => { act('revise', editing); setEditing(null); }}>Save and check</button>
              <button className="btn btn-secondary btn-sm" onClick={() => setEditing(null)}>Cancel</button>
            </>
          ) : (
            <>
              {status === 'VERIFIED' && mayApprove && (
                <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => act('approve', { payloadHash: operation.payload_hash })}><Check className="w-4 h-4 mr-1" /> Approve and send</button>
              )}
              {status === 'NEEDS_REVIEW' && mayApprove && operation.checks_passed === 1 && !operation.provider_ref && (
                <button className="btn btn-secondary btn-sm" disabled={busy} onClick={resolve}>Accept with a note</button>
              )}
              {editable && <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setEditing({ subject: payload.subject, text: payload.text })}><Pencil className="w-4 h-4 mr-1" /> Edit</button>}
              {editable && status === 'NEEDS_REVIEW' && <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => act('recheck', {})}><RefreshCw className="w-4 h-4 mr-1" /> Check again</button>}
              {['VERIFIED', 'NEEDS_REVIEW'].includes(status) && mayApprove && (
                <button className="btn btn-ghost btn-sm text-danger" disabled={busy} onClick={() => act('reject', {})}><X className="w-4 h-4 mr-1" /> Reject</button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
