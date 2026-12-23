import { z } from 'zod';
import { constantTimeEqual, fromBase64, hmacSha256 } from '../lib/crypto';
import type { Row, TenantStore } from '../lib/d1';
import { email, optionalEmail } from '../lib/fields';
import { AppError } from '../lib/http';
import type { Env } from '../lib/types';
import type { SendResult } from './whatsapp';

// Email through Resend: sending, and authenticating what it reports back.
// Cloudflare's own Email Service is transactional only, so outreach cannot use it.

const SEND_TIMEOUT_MS = 20_000;
const WEBHOOK_TOLERANCE_S = 5 * 60;

export interface Sender {
  name: string;
  email: string;
  reply_to: string | null;
  address: string;
}

const oneLine = (max: number, pattern: RegExp) => z.string().trim().min(1).max(max).regex(pattern);
const senderConfig = z.object({
  // Goes into the From header, so nothing that has a meaning there.
  from_name: oneLine(100, /^[^\p{Cc}"<>\\,;:@]+$/u),
  from_email: email,
  reply_to: optionalEmail,
  postal_address: oneLine(300, /^[^\p{Cc}]+$/u),
});

export const validEmail = (value: unknown) => email.safeParse(value).data === value;

// Who the workspace writes as. Kept in the `email` integration.
export async function emailSender(store: TenantStore): Promise<Sender | null> {
  const integration = await store.selectOne('integrations', { provider: 'email' });
  const { data } = senderConfig.safeParse(integration?.config);
  return data ? { name: data.from_name, email: data.from_email, reply_to: data.reply_to ?? null, address: data.postal_address } : null;
}

interface Credentials {
  apiKey: string;
  origin: string;
}

// The key can send as every domain in one Resend account, so it belongs to one workspace.
export function emailCredentials(env: Env, tenantId: string): Credentials {
  const url = URL.canParse(env.PUBLIC_URL ?? '') ? new URL(env.PUBLIC_URL!) : null;
  const usable = url && (url.protocol === 'https:' || url.hostname === 'localhost');
  if (!env.RESEND_API_KEY || !env.EMAIL_TENANT_ID || env.EMAIL_TENANT_ID !== tenantId || !usable) {
    throw new AppError(503, 'Email is not configured for this workspace', 'EMAIL_NOT_CONFIGURED');
  }
  return { apiKey: env.RESEND_API_KEY, origin: url.origin };
}

export async function sendEmail(credentials: Credentials, operationId: string, payload: Row): Promise<SendResult> {
  const sender: Sender = payload.sender;
  // The id is random and all it can do is stop messages to its recipient.
  const unsubscribe = `${credentials.origin}/api/v1/unsubscribe/${operationId}`;
  const footer = `--\n${sender.name}, ${sender.address}\nYou are getting this because you agreed to hear from ${sender.name}.\nStop these emails: ${unsubscribe}`;
  let response: Response;
  let data: any;
  try {
    response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${credentials.apiKey}`,
        'Content-Type': 'application/json',
        'User-Agent': 'webaura-growth-os',
        // Resend sends at most once per key for 24 hours, even if a person tries again.
        'Idempotency-Key': operationId,
      },
      body: JSON.stringify({
        from: `${sender.name} <${sender.email}>`,
        to: [payload.to],
        ...(sender.reply_to ? { reply_to: sender.reply_to } : {}),
        subject: payload.subject,
        text: `${payload.text}\n\n${footer}`,
        headers: { 'List-Unsubscribe': `<${unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
        // Echoed in every webhook, so a send whose response we lost can still be matched.
        tags: [{ name: 'operation_id', value: operationId }],
      }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    data = await response.json().catch(() => null);
  } catch {
    return { outcome: 'unknown', message: 'No response from Resend' };
  }
  if (response.ok) {
    return typeof data?.id === 'string' && data.id ? { outcome: 'accepted', providerRef: data.id } : { outcome: 'unknown', message: 'Resend answered without a message id' };
  }
  const message = `Resend error ${response.status}: ${String(data?.message ?? 'no details').slice(0, 200)}`;
  if (response.status === 429) return { outcome: 'rate_limited', message };
  // 409: this key was used before, so an earlier version may already have gone out.
  if (response.status >= 500 || response.status === 409) return { outcome: 'unknown', message };
  return { outcome: 'rejected', message };
}

// Resend signs with Svix: HMAC over "id.timestamp.body", possibly several signatures.
export async function validResendSignature(secret: string | undefined, body: string, header: (name: string) => string | undefined): Promise<boolean> {
  const [id, timestamp, signatures] = [header('svix-id'), header('svix-timestamp'), header('svix-signature')];
  if (!secret || !id || !signatures || !/^\d{1,12}$/.test(timestamp ?? '')) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > WEBHOOK_TOLERANCE_S) return false;
  try {
    const expected = await hmacSha256(fromBase64(secret.replace(/^whsec_/, '')), `${id}.${timestamp}.${body}`);
    return signatures.split(' ').some((item) => item.startsWith('v1,') && constantTimeEqual(fromBase64(item.slice(3)), expected));
  } catch {
    return false; // Not base64.
  }
}

const EVENTS = ['sent', 'delivered', 'delivery_delayed', 'bounced', 'failed', 'suppressed', 'complained'];

export function extractEmailEvent(body: any, key: string): { event_key: string; provider_ref: string; kind: string; payload: Row } | null {
  const status = typeof body?.type === 'string' ? body.type.replace(/^email\./, '') : '';
  const data = body?.data;
  if (!EVENTS.includes(status) || typeof data?.email_id !== 'string') return null;
  const tags = Array.isArray(data.tags) ? Object.fromEntries(data.tags.map((tag: any) => [tag?.name, tag?.value])) : data.tags;
  const reason = data.bounce?.message ?? data.failed?.reason ?? data.suppressed?.message;
  return {
    event_key: key,
    provider_ref: data.email_id,
    kind: 'status',
    payload: {
      status,
      operation_id: typeof tags?.operation_id === 'string' ? tags.operation_id : null,
      to: [data.to].flat().filter((item) => typeof item === 'string').map((item: string) => item.toLowerCase()),
      // A full mailbox is temporary; an address that does not exist is not.
      dead_address: status === 'suppressed' || (status === 'bounced' && data.bounce?.type === 'Permanent'),
      reason: typeof reason === 'string' ? reason.slice(0, 300) : null,
    },
  };
}
