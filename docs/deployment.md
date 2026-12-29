# WebAura Growth OS - Deployment Guide

## Overview

This guide covers deploying WebAura Growth OS to production using Cloudflare and Supabase.

## Prerequisites

### Accounts Required
1. **Cloudflare Account** - For Workers, Pages, KV, Queues, Workflows, R2
2. **Supabase Account** - For PostgreSQL, Auth, Storage
3. **GitHub Account** - For CI/CD
4. **AI Provider Accounts** - OpenAI, Anthropic, Google AI, OpenRouter (as needed)

### Local Tools
- Node.js 20+
- Docker & Docker Compose
- Wrangler CLI (`npm install -g wrangler`)
- Supabase CLI (`npm install -g supabase`)
- Git

## Environment Setup

### 1. Clone Repository
```bash
git clone https://github.com/your-org/webaura-growth-os.git
cd webaura-growth-os
```

### 2. Configure Environment Variables

Copy the example file and fill in your values:
```bash
cp .env.example .env
```

Required variables:
```bash
# Supabase
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key

# Cloudflare
CLOUDFLARE_ACCOUNT_ID=your-account-id
CLOUDFLARE_API_TOKEN=your-api-token

# JWT Secret (generate with: openssl rand -base64 32)
JWT_SECRET=your-32-char-secret

# AI Providers (at least one required)
OPENAI_API_KEY=sk-...
ANTHROPIC_API_KEY=sk-ant-...
GOOGLE_AI_API_KEY=...
OPENROUTER_API_KEY=sk-or-...

# OAuth Providers (for integrations)
FACEBOOK_CLIENT_ID=...
FACEBOOK_CLIENT_SECRET=...
FACEBOOK_REDIRECT_URI=https://webaura-backend-staging.ngaatendwew.workers.dev/api/v1/integrations/oauth/facebook/callback
INSTAGRAM_CLIENT_ID=...
LINKEDIN_CLIENT_ID=...
TWITTER_CLIENT_ID=...
TIKTOK_CLIENT_ID=...
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_REDIRECT_URI=https://webaura-backend-staging.ngaatendwew.workers.dev/api/v1/integrations/oauth/google/callback
SHOPIFY_CLIENT_ID=...
WORDPRESS_CLIENT_ID=...

# Application
APP_URL=https://growth.webaura.co.zw
ADMIN_EMAIL=admin@webaura.co.zw
```

## Local Development

### Using Docker Compose (Recommended)

```bash
cd deployment
docker-compose up -d
```

This starts:
- Frontend dev server (port 5173)
- Backend dev server (port 8787)
- Local Supabase (PostgreSQL, Auth, REST, Storage)
- Redis for caching

Access:
- Frontend: http://localhost:5173
- Backend API: http://localhost:8787/api/v1
- Supabase Studio: http://localhost:54323

### Manual Development

**Terminal 1 - Frontend:**
```bash
cd src/frontend
npm install
npm run dev
```

**Terminal 2 - Backend:**
```bash
cd src/backend
npm install
npm run dev
```

**Terminal 3 - Database (if not using Docker):**
```bash
# Run migrations
psql -h localhost -U postgres -d webaura -f ../src/database/schema.sql
psql -h localhost -U postgres -d webaura -f ../src/database/rls.sql
psql -h localhost -U postgres -d webaura -f ../src/database/migrations/002_workflows_and_approvals.sql
```

## Database Setup

### Supabase Project Creation

1. Create new Supabase project at https://supabase.com
2. Note the project URL and API keys
3. Run migrations:

```bash
# Using Supabase CLI
supabase login
supabase link --project-ref your-project-ref
supabase db push

# Or manually run SQL files in order:
# 1. src/database/schema.sql
# 2. src/database/rls.sql
# 3. src/database/migrations/002_workflows_and_approvals.sql
```

### Configure Auth Providers

In Supabase Dashboard > Authentication > Providers:
- Enable Email/Password
- Configure OAuth providers (Google, GitHub, etc.)
- Set Site URL: `https://growth.webaura.co.zw`
- Add Redirect URLs: `https://growth.webaura.co.zw/**`

### Row Level Security

Verify RLS is enabled on all tenant tables:
```sql
SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public';
```

All tables should show `rowsecurity = true`.

## Cloudflare Deployment

### 1. Frontend (Cloudflare Pages)

**Option A: GitHub Integration (Recommended)**
1. Push code to GitHub
2. Go to Cloudflare Pages > Create a project
3. Connect to GitHub repository
4. Build settings:
   - Framework preset: Vite
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Root directory: `src/frontend`
5. Environment variables (add in Pages settings):
   - `VITE_API_URL` = `https://webaura-backend-staging.ngaatendwew.workers.dev/api/v1`
   - `VITE_SUPABASE_URL` = your Supabase URL
   - `VITE_SUPABASE_ANON_KEY` = your Supabase anon key
6. Custom domain: `growth.webaura.co.zw`

**Option B: Wrangler Deploy**
```bash
cd src/frontend
npm run build
wrangler pages deploy dist --project-name=webaura-frontend
```

### 2. Backend (Cloudflare Workers)

```bash
cd src/backend

# Configure wrangler.toml with your account ID
# Set up KV namespace:
wrangler kv:namespace create "WEBAURA_KV"
# Add the namespace ID to wrangler.toml

# Set up D1 database (optional, for edge caching):
wrangler d1 create webaura
# Add database ID to wrangler.toml

# Deploy
wrangler deploy --env production
```

### 3. Set Worker Secrets

```bash
# Set all secrets for production
wrangler secret put SUPABASE_URL --env production
wrangler secret put SUPABASE_ANON_KEY --env production
wrangler secret put SUPABASE_SERVICE_ROLE_KEY --env production
wrangler secret put JWT_SECRET --env production
wrangler secret put OPENAI_API_KEY --env production
wrangler secret put ANTHROPIC_API_KEY --env production
wrangler secret put GOOGLE_AI_API_KEY --env production
wrangler secret put OPENROUTER_API_KEY --env production

# OAuth secrets
wrangler secret put FACEBOOK_CLIENT_ID --env production
wrangler secret put FACEBOOK_CLIENT_SECRET --env production
wrangler secret put INSTAGRAM_CLIENT_ID --env production
wrangler secret put INSTAGRAM_CLIENT_SECRET --env production
wrangler secret put LINKEDIN_CLIENT_ID --env production
wrangler secret put LINKEDIN_CLIENT_SECRET --env production
wrangler secret put TWITTER_CLIENT_ID --env production
wrangler secret put TWITTER_CLIENT_SECRET --env production
wrangler secret put TIKTOK_CLIENT_ID --env production
wrangler secret put TIKTOK_CLIENT_SECRET --env production
wrangler secret put GOOGLE_CLIENT_ID --env production
wrangler secret put GOOGLE_CLIENT_SECRET --env production
```

### 4. Configure Custom Domains

**Frontend (Pages):**
- `growth.webaura.co.zw` → Pages project

**Backend (Workers):**
- `webaura-backend-staging.ngaatendwew.workers.dev` → Workers route
- In Cloudflare Dashboard > Workers > Triggers > Custom Domains

### 5. DNS Configuration

In Cloudflare DNS:
```
Type    Name    Target                          Proxy
CNAME   app     webaura-frontend.pages.dev      Proxied
CNAME   api     webaura-backend.workers.dev     Proxied
```

## CI/CD Pipeline

The GitHub Actions workflow (`.github/workflows/ci-cd.yml`) handles:
1. Lint & Type Check
2. Unit & Integration Tests
3. Build Artifacts
4. Deploy to Cloudflare (staging on PR, production on main)
5. Database Migrations
6. Health Checks

### Required GitHub Secrets

Go to Repository > Settings > Secrets > Actions and add:

```
# Cloudflare
CLOUDFLARE_API_TOKEN
CLOUDFLARE_ACCOUNT_ID

# Supabase
SUPABASE_ACCESS_TOKEN
SUPABASE_PROJECT_REF

# Application
VITE_API_URL
VITE_SUPABASE_URL
VITE_SUPABASE_ANON_KEY

# Backend Secrets
SUPABASE_URL
SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
JWT_SECRET
OPENAI_API_KEY
ANTHROPIC_API_KEY
GOOGLE_AI_API_KEY
OPENROUTER_API_KEY
APP_URL

# OAuth (as needed)
FACEBOOK_CLIENT_ID
FACEBOOK_CLIENT_SECRET
...
```

## Post-Deployment Verification

### 1. Health Checks
```bash
# Frontend
curl https://webaura-backend-staging.ngaatendwew.workers.dev/health

# Backend
curl https://webaura-backend-staging.ngaatendwew.workers.dev/health
```

### 2. Authentication Flow
1. Visit `https://growth.webaura.co.zw/register`
2. Create account with tenant
3. Verify login works
4. Test tenant switching

### 3. Integration Testing
1. Go to Integrations page
2. Add Facebook/Instagram integration
3. Complete OAuth flow
4. Verify connected account appears

### 4. AI Agent Testing
1. Go to AI Agents page
2. Run a test agent
3. Verify execution completes
4. Check cost tracking

### 5. Database Verification
```sql
-- Check RLS is working
SET LOCAL jwt.claims = '{"sub": "user-id", "tenant_id": "tenant-id", "role": "owner"}'::jsonb;
SELECT * FROM prospects; -- Should only show tenant's prospects
```

## Monitoring & Maintenance

### Logs
- **Frontend**: Cloudflare Pages > Deployments > Functions logs
- **Backend**: Cloudflare Workers > Logs > Real-time logs
- **Database**: Supabase Dashboard > Logs

### Metrics to Monitor
- API latency (p50, p95, p99)
- Error rates
- AI token usage and costs
- Queue depths
- Database query performance
- Active tenants/users

### Alerts (Configure in Cloudflare/Supabase)
- Error rate > 1%
- API latency p99 > 5s
- AI cost > budget threshold
- Queue backlog > 1000
- Database CPU > 80%

### Backup Strategy
- **Supabase**: Automatic daily backups (point-in-time recovery)
- **Cloudflare**: KV/D1 have built-in replication
- **Code**: GitHub repository

### Updates
1. Create feature branch
2. Open PR → runs CI/CD to staging
3. Test on staging
4. Merge to main → production deployment
5. Run migrations if needed: `supabase db push`

## Troubleshooting

### Common Issues

**1. CORS Errors**
- Check `wrangler.toml` CORS settings
- Verify frontend URL in backend CORS config

**2. Auth Failures**
- Verify JWT_SECRET matches in frontend/backend
- Check Supabase Auth settings
- Ensure redirect URLs are correct

**3. RLS Not Working**
- Verify JWT has `tenant_id` claim
- Check `has_tenant_access()` function exists
- Test with `SET LOCAL jwt.claims`

**4. AI Agent Failures**
- Check API keys are set in Worker secrets
- Verify model availability
- Check rate limits

**5. OAuth Redirect Issues**
- Verify redirect URIs match exactly
- Check provider app settings
- Ensure HTTPS in production

### Debug Commands
```bash
# View Worker logs
wrangler tail --env production

# Test Worker locally
wrangler dev --env production

# Check KV values
wrangler kv:key get "key" --namespace-id=xxx --env production

# Run migrations
supabase db push --project-ref xxx
```

## Security Checklist

- [ ] All secrets in Cloudflare Workers secrets (not in code)
- [ ] JWT_SECRET is 32+ random characters
- [ ] RLS enabled on all tenant tables
- [ ] API rate limiting configured
- [ ] CORS restricted to known domains
- [ ] OAuth redirect URIs use HTTPS
- [ ] Supabase Auth providers configured correctly
- [ ] Database backups enabled
- [ ] Audit logging active
- [ ] Error messages don't leak sensitive data

## Cost Optimization

### Cloudflare
- Workers: Free tier includes 100k requests/day
- Pages: Free tier includes 500 builds/month
- KV: Free tier includes 1 GB storage
- Queues: Free tier includes 1M messages/month

### Supabase
- Database: Free tier 500 MB
- Auth: Free tier 50k MAU
- Storage: Free tier 1 GB
- Functions: Free tier 2M invocations

### AI Providers
- Use model routing for cost optimization
- Set per-tenant budgets
- Monitor usage in dashboard
- Prefer gpt-4o-mini/claude-3-haiku for routine tasks

## Rollback Procedure

1. **Frontend**: Cloudflare Pages > Deployments > Rollback to previous
2. **Backend**: `wrangler rollback --env production`
3. **Database**: Supabase > Database > Backups > Restore
4. **DNS**: Revert DNS changes if needed

## Support Contacts

- **Cloudflare Support**: Enterprise plan required for SLA
- **Supabase Support**: Pro plan includes email support
- **Internal**: DevOps team / On-call rotation