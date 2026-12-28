import { Hono } from 'hono';
import type { MiddlewareHandler } from 'hono';
import { cors } from 'hono/cors';
import { jwt } from 'hono/jwt';
import type { AppEnv } from './lib/types';
import { authRoutes } from './routes/auth';
import { tenantRoutes } from './routes/tenant';
import { integrationRoutes } from './routes/integrations';
import { agentRoutes } from './routes/agents';
import { prospectRoutes } from './routes/prospects';
import { contentRoutes } from './routes/content';

const app = new Hono<AppEnv>();

// CORS middleware. Origins come from ALLOWED_ORIGINS (comma separated) with safe defaults.
const DEFAULT_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:5174',
  'https://app.webaura.co.zw',
  'https://growth.webaura.co.zw',
  'https://webaura-growth-frontend-staging.ngaatendwew.workers.dev',
];
app.use('*', cors({
  origin: (origin, c) => {
    const configured = (c.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((value: string) => value.trim())
      .filter(Boolean);
    const allowed = configured.length ? configured : DEFAULT_ORIGINS;
    if (!origin) return null;
    return allowed.includes(origin) ? origin : null;
  },
  allowHeaders: ['Content-Type', 'Authorization'],
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  credentials: true,
}));

// Health check
app.get('/health', (c) => c.json({ status: 'ok', timestamp: new Date().toISOString() }));

// JWT middleware for protected routes. The secret comes from the request's
// bindings, so the middleware is created per request. Auth routes handle their
// own credentials (login/register/refresh) and must stay public.
const jwtMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.path.startsWith('/api/v1/auth')) {
    return next();
  }
  const middleware = jwt({ secret: c.env.JWT_SECRET, alg: 'HS256' });
  return middleware(c, next);
};

// Apply JWT to protected routes
app.use('/api/v1/*', jwtMiddleware);

// Routes
app.route('/api/v1/auth', authRoutes);
app.route('/api/v1/tenants', tenantRoutes);
app.route('/api/v1/integrations', integrationRoutes);
app.route('/api/v1/agents', agentRoutes);
app.route('/api/v1/prospects', prospectRoutes);
app.route('/api/v1/content', contentRoutes);

export default app;
