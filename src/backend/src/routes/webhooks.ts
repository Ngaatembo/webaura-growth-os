import { Hono } from 'hono';
import { constantTimeEqualText } from '../lib/crypto';
import type { AppEnv } from '../lib/types';
import { extractEmailEvent, validResendSignature } from '../services/email';
import { receiveEvents } from '../services/outreach';
import { extractEvents, validSignature } from '../services/whatsapp';

// Public endpoints: the signature is the only authentication.
export const webhookRoutes = new Hono<AppEnv>();

webhookRoutes.get('/whatsapp', async (c) => {
  const expected = c.env.WHATSAPP_VERIFY_TOKEN;
  const given = c.req.query('hub.verify_token') ?? '';
  if (!expected || c.req.query('hub.mode') !== 'subscribe' || !(await constantTimeEqualText(given, expected))) return c.text('Forbidden', 403);
  return c.text(c.req.query('hub.challenge') ?? '');
});

webhookRoutes.post('/whatsapp', async (c) => {
  const body = await c.req.text();
  if (!(await validSignature(c.env.WHATSAPP_APP_SECRET, body, c.req.header('X-Hub-Signature-256')))) return c.text('Forbidden', 403);
  // Not configured yet: a non-2xx makes Meta deliver it again later instead of losing it.
  if (!c.env.WHATSAPP_TENANT_ID || !c.env.WHATSAPP_PHONE_NUMBER_ID) return c.text('Not configured', 503);
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return c.text('Bad request', 400);
  }
  await receiveEvents(c.env, c.env.WHATSAPP_TENANT_ID, 'whatsapp', extractEvents(parsed, c.env.WHATSAPP_PHONE_NUMBER_ID));
  return c.text('OK');
});

webhookRoutes.post('/resend', async (c) => {
  const body = await c.req.text();
  if (!(await validResendSignature(c.env.RESEND_WEBHOOK_SECRET, body, (name) => c.req.header(name)))) return c.text('Forbidden', 403);
  if (!c.env.EMAIL_TENANT_ID) return c.text('Not configured', 503);
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return c.text('Bad request', 400);
  }
  const event = extractEmailEvent(parsed, c.req.header('svix-id')!);
  if (event) await receiveEvents(c.env, c.env.EMAIL_TENANT_ID, 'resend', [event]);
  return c.text('OK');
});
