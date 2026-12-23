import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { apiClient } from '../lib/api';

interface Saved {
  id: string;
  provider: string;
  config: Record<string, any>;
}

interface Field {
  key: string;
  label: string;
  type?: string;
  optional?: boolean;
  placeholder?: string;
}

const CHANNELS: { provider: string; name: string; help: string; fields: Field[] }[] = [
  {
    provider: 'email',
    name: 'Email sender',
    help: 'The address must belong to a domain verified in Resend. Every email shows the postal address and an unsubscribe link.',
    fields: [
      { key: 'from_name', label: 'Sender name', placeholder: 'KwikQuote' },
      { key: 'from_email', label: 'Sender address', type: 'email' },
      { key: 'reply_to', label: 'Replies go to (optional)', type: 'email', optional: true },
      { key: 'postal_address', label: 'Business postal address' },
    ],
  },
  {
    provider: 'whatsapp',
    name: 'WhatsApp template',
    help: 'The template Meta approved, with two variables: first name, then message.',
    fields: [
      { key: 'template_name', label: 'Template name' },
      { key: 'template_language', label: 'Language code', placeholder: 'en' },
    ],
  },
];

// These have their own form, and no account to connect.
export const CHANNEL_PROVIDERS = CHANNELS.map((channel) => channel.provider);

// The public half of each channel's setup. Keys and tokens are Worker secrets.
export function ChannelSettings({ integrations }: { integrations: Saved[] }) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
      {CHANNELS.map((channel) => (
        <ChannelForm key={channel.provider} {...channel} saved={integrations.find((row) => row.provider === channel.provider)} />
      ))}
    </div>
  );
}

function ChannelForm({ provider, name, help, fields, saved }: (typeof CHANNELS)[number] & { saved?: Saved }) {
  const queryClient = useQueryClient();
  const [edits, setEdits] = useState<Record<string, string>>({});
  const value = (key: string) => edits[key] ?? saved?.config?.[key] ?? '';

  const save = useMutation({
    mutationFn: () => {
      const config = { ...saved?.config, ...Object.fromEntries(fields.map(({ key }) => [key, value(key).trim()])) };
      return saved ? apiClient.patch(`/integrations/${saved.id}`, { config }) : apiClient.post('/integrations', { provider, providerType: 'communication', name, config });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['integrations'] });
      setEdits({});
    },
  });

  return (
    <form className="card" onSubmit={(event) => { event.preventDefault(); save.mutate(); }}>
      <div className="card-header"><h2 className="font-semibold text-gray-900">{name}</h2></div>
      <div className="card-body space-y-4">
        <p className="text-sm text-gray-500">{help}</p>
        {fields.map(({ key, label, type = 'text', optional, placeholder }) => (
          <div key={key}>
            <label className="label" htmlFor={`${provider}-${key}`}>{label}</label>
            <input id={`${provider}-${key}`} className="input" type={type} required={!optional} placeholder={placeholder} value={value(key)} onChange={(event) => setEdits({ ...edits, [key]: event.target.value })} />
          </div>
        ))}
        <button className="btn btn-primary" disabled={save.isPending || !Object.keys(edits).length}>
          {save.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : saved && !Object.keys(edits).length ? 'Saved' : 'Save'}
        </button>
      </div>
    </form>
  );
}
