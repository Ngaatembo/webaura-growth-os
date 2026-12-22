import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { jwt } from 'hono/jwt';
import { supabase } from './lib/supabase';
import { authRoutes } from './routes/auth';
import { tenantRoutes } from './routes/tenant';
import { integrationRoutes } from './routes/integrations';
import { agentRoutes } from './routes/agents';
import { prospectRoutes } from './routes/prospects';
import { contentRoutes } from './routes/content';

type Env = {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  JWT_SECRET: string;
};

const app = new Hono<{ Bindings: Env }>();

// CORS middleware
app.use('*', cors({
  origin: ['http://localhost:5173', 'https://app.webaura.co.zw'],
  allowHeaders: ['Content-Type', 'Authorization'],
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  credentials: true,
}));

// Health check
app.get('/health', (c) => c.json({ status: 'ok', timestamp: new Date().toISOString() }));

// JWT middleware for protected routes
const jwtMiddleware = jwt({
  secret: c => c.env.JWT_SECRET,
});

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