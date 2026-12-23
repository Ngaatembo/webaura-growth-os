import { Hono } from 'hono';
import { constantTimeEqualText } from '../lib/crypto';
import type { AppEnv } from '../lib/types';
import { receiveWhatsAppEvents } from '../services/outreach';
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
  await receiveWhatsAppEvents(c.env, c.env.WHATSAPP_TENANT_ID, extractEvents(parsed, c.env.WHATSAPP_PHONE_NUMBER_ID));
  return c.text('OK');
});
