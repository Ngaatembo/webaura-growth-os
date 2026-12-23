import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { handleQueue, sweep } from './jobs';
import { AppError } from './lib/http';
import type { AppEnv, Env, Job } from './lib/types';
import { agentRoutes } from './routes/agents';
import { authRoutes } from './routes/auth';
import { contentRoutes } from './routes/content';
import { dashboardRoutes } from './routes/dashboard';
import { integrationRoutes } from './routes/integrations';
import { operationRoutes, outreachRoutes } from './routes/operations';
import { prospectRoutes } from './routes/prospects';
import { tenantRoutes } from './routes/tenant';
import { unsubscribeRoutes } from './routes/unsubscribe';
import { webhookRoutes } from './routes/webhooks';

export const app = new Hono<AppEnv>();

app.use('*', secureHeaders());
app.use('/api/*', cors({
  // Same-origin in production; APP_URL covers a separately hosted UI and local dev.
  origin: (origin, c) => (c.env.APP_URL && origin === c.env.APP_URL ? origin : null),
  allowHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
  allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
}));

app.get('/health', async (c) => {
  try {
    // A column from the newest migration, so code ahead of its schema is not "ok".
    await c.env.WEBAURA_DB.prepare('SELECT email_opt_in_at FROM contacts LIMIT 1').all();
    return c.json({ status: 'ok', timestamp: new Date().toISOString() });
  } catch {
    return c.json({ status: 'error', reason: 'database unavailable or not migrated' }, 503);
  }
});

app.route('/api/v1/auth', authRoutes);
app.route('/api/v1/tenants', tenantRoutes);
app.route('/api/v1/integrations', integrationRoutes);
app.route('/api/v1/agents', agentRoutes);
app.route('/api/v1/outreach', outreachRoutes);
app.route('/api/v1/operations', operationRoutes);
app.route('/api/v1/prospects', prospectRoutes);
app.route('/api/v1/content', contentRoutes);
app.route('/api/v1/dashboard', dashboardRoutes);
app.route('/api/v1/webhooks', webhookRoutes);
app.route('/api/v1/unsubscribe', unsubscribeRoutes);

app.notFound((c) => c.json({ error: 'Not found' }, 404));

app.onError((error, c) => {
  if (error instanceof AppError) return c.json({ error: error.message, code: error.code }, error.status);
  const requestId = c.req.header('cf-ray') ?? crypto.randomUUID();
  console.error(JSON.stringify({ event: 'unhandled_error', request_id: requestId, path: c.req.path, error: error.message, stack: error.stack }));
  return c.json({ error: 'Something went wrong', request_id: requestId }, 500);
});

export default {
  fetch: app.fetch,
  queue: handleQueue,
  scheduled: (_controller, env, ctx) => ctx.waitUntil(sweep(env)),
} satisfies ExportedHandler<Env, Job>;
