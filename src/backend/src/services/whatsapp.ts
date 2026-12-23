import { canonicalJson, constantTimeEqual, hmacSha256 } from '../lib/crypto';
import type { Row, TenantStore } from '../lib/d1';
import { AppError } from '../lib/http';
import type { Env } from '../lib/types';

// WhatsApp Cloud API: sending, and authenticating what it sends back.

export const E164 = /^\+[1-9]\d{7,14}$/;
const SEND_TIMEOUT_MS = 20_000;
export const SERVICE_WINDOW_MS = 24 * 60 * 60_000;

// Graph error codes that mean "slow down, nothing was sent".
const RATE_LIMIT_CODES = new Set([4, 80007, 130429, 131048, 131056]);

export type SendResult =
  | { outcome: 'accepted'; providerRef: string }
  | { outcome: 'rate_limited'; message: string }
  | { outcome: 'rejected'; message: string }
  // We cannot tell whether it was sent, so it must never be retried blindly.
  | { outcome: 'unknown'; message: string };

export interface Template {
  name: string;
  language: string;
}

interface Credentials {
  token: string;
  phoneNumberId: string;
}

// The WHATSAPP_* secrets belong to one business. Any other tenant gets an error,
// never someone else's sender number.
export function whatsappCredentials(env: Env, tenantId: string): Credentials {
  if (!env.WHATSAPP_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID || !env.WHATSAPP_TENANT_ID || env.WHATSAPP_TENANT_ID !== tenantId) {
    throw new AppError(503, 'WhatsApp is not configured for this workspace', 'WHATSAPP_NOT_CONFIGURED');
  }
  return { token: env.WHATSAPP_TOKEN, phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID };
}

export async function whatsappTemplate(store: TenantStore): Promise<Template | null> {
  const integration = await store.selectOne('integrations', { provider: 'whatsapp' });
  const name = integration?.config?.template_name;
  const language = integration?.config?.template_language;
  return typeof name === 'string' && name && typeof language === 'string' && language ? { name, language } : null;
}

// WhatsApp allows free text only within 24 hours of the customer's last message.
export async function insideServiceWindow(store: TenantStore, contactId: string): Promise<boolean> {
  const conversations = await store.select('conversations', { where: { contact_id: contactId, channel: 'whatsapp' } });
  if (!conversations.length) return false;
  return (
    (await store.count('messages', {
      conversation_id: { op: 'in', value: conversations.map((row) => row.id) },
      direction: 'incoming',
      // A minute of slack so a send that is slightly delayed is still inside.
      created_at: { op: '>=', value: new Date(Date.now() - SERVICE_WINDOW_MS + 60_000).toISOString() },
    })) > 0
  );
}

export async function sendWhatsApp(
  env: Env,
  credentials: Credentials,
  message: { operationId: string; to: string; firstName: string; text: string; template: Template | null },
): Promise<SendResult> {
  const { template } = message;
  const body: Row = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: message.to.slice(1),
    // Echoed in every status webhook, so a send whose response we lost can still be matched.
    biz_opaque_callback_data: message.operationId,
    ...(template
      ? {
          type: 'template',
          template: {
            name: template.name,
            language: { code: template.language },
            components: [{ type: 'body', parameters: [{ type: 'text', text: message.firstName }, { type: 'text', text: message.text }] }],
          },
        }
      : { type: 'text', text: { preview_url: false, body: message.text } }),
  };

  let response: Response;
  let data: any;
  try {
    response = await fetch(`https://graph.facebook.com/${env.WHATSAPP_API_VERSION || 'v25.0'}/${credentials.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${credentials.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    data = await response.json().catch(() => null);
  } catch {
    return { outcome: 'unknown', message: 'No response from WhatsApp' };
  }
  const providerRef = data?.messages?.[0]?.id;
  if (response.ok) {
    return typeof providerRef === 'string' && providerRef
      ? { outcome: 'accepted', providerRef }
      : { outcome: 'unknown', message: 'WhatsApp answered without a message id' };
  }
  const code = Number(data?.error?.code);
  const detail = `WhatsApp error ${Number.isFinite(code) ? code : response.status}: ${String(data?.error?.message ?? 'no details').slice(0, 200)}`;
  if (response.status === 429 || RATE_LIMIT_CODES.has(code)) return { outcome: 'rate_limited', message: detail };
  if (response.status >= 500) return { outcome: 'unknown', message: detail };
  return { outcome: 'rejected', message: detail };
}

export async function validSignature(secret: string | undefined, body: string, header: string | undefined): Promise<boolean> {
  const match = /^sha256=([0-9a-f]{64})$/.exec(header ?? '');
  if (!secret || !match) return false;
  const given = Uint8Array.from(match[1].match(/../g)!, (hex) => Number.parseInt(hex, 16));
  return constantTimeEqual(await hmacSha256(secret, body), given);
}

export interface WhatsAppEvent {
  event_key: string;
  provider_ref: string;
  kind: 'status' | 'message';
  payload: Row;
}

export function extractEvents(body: any, phoneNumberId: string): WhatsAppEvent[] {
  const events: WhatsAppEvent[] = [];
  const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);
  for (const entry of list(body?.entry)) {
    for (const change of list(entry?.changes)) {
      const value = change?.value;
      if (change?.field !== 'messages' || value?.metadata?.phone_number_id !== phoneNumberId) continue;
      for (const status of list(value.statuses)) {
        if (typeof status?.id !== 'string' || typeof status?.status !== 'string') continue;
        events.push({
          event_key: `status:${status.id}:${status.status}`,
          provider_ref: status.id,
          kind: 'status',
          payload: { status: status.status, timestamp: status.timestamp, operation_id: status.biz_opaque_callback_data ?? null, errors: status.errors ?? null },
        });
      }
      for (const message of list(value.messages)) {
        if (typeof message?.id !== 'string' || typeof message?.from !== 'string') continue;
        const text = message.text?.body ?? message.button?.text ?? message.interactive?.button_reply?.title ?? null;
        events.push({
          event_key: `message:${message.id}`,
          provider_ref: message.id,
          kind: 'message',
          payload: { from: message.from, type: message.type ?? 'unknown', timestamp: message.timestamp, text: typeof text === 'string' ? text : canonicalJson({ unsupported: message.type ?? null }) },
        });
      }
    }
  }
  return events;
}
