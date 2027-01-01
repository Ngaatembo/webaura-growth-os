# WebAura Growth OS

A multi-tenant AI-powered marketing, sales and business growth management platform.

## Legal operator and product identity

**WebAura Solutions is a trading name of NAVYSKY INNOVATIONS (PRIVATE) LIMITED**, a company registered in Zimbabwe. WebAura operates as a business division and trading brand under the company’s legal ownership and corporate oversight. The company operates the WebAura website and Growth OS service. Registered office: 12705 Timire Park, Ruwa, Zimbabwe. Company contact: navyskyinnovations@gmail.com. Customer support: supportwebaura@gmail.com.

Public legal pages are published with the frontend at `/privacy-policy.html`, `/terms.html`, and `/contact.html`.

## Overview

WebAura Growth OS is a comprehensive SaaS platform that enables WebAura (a Zimbabwe-based digital solutions company) to deliver managed marketing and sales services to multiple businesses through one secure, automated platform.

### Key Features

- **Multi-tenant Architecture**: Complete data isolation between client businesses
- **AI Agent Workforce**: 12 specialized AI agents for business strategy, market research, prospecting, sales, content, advertising, SEO, and analytics
- **Integration Platform**: Connect social media, advertising, analytics, and communication platforms
- **Content Management**: Create, approve, schedule, and publish content across platforms
- **Prospecting & CRM**: Discover, qualify, and manage prospects through the sales pipeline
- **Real-time Dashboard**: Monitor KPIs, pipeline, content calendar, and AI agent activity
- **Role-based Access Control**: Platform owner, WebAura admins, client owners, managers, employees, approvers

## Tech Stack

### Frontend
- React 18 + TypeScript
- Vite for development and building
- Tailwind CSS for styling
- TanStack Query for server state management
- React Router for navigation
- Lucide React for icons
- Recharts for data visualization

### Backend
- Cloudflare Workers (Hono framework)
- TypeScript
- Supabase (PostgreSQL + Auth + Storage)
- Row Level Security (RLS) for multi-tenant isolation

### Database
- PostgreSQL (via Supabase)
- UUID primary keys
- Comprehensive RLS policies
- Automated timestamp triggers

### AI Infrastructure
- Multi-provider model router (OpenAI, Anthropic, Google, OpenRouter)
- Task-based model selection
- Provider health monitoring
- Cost tracking and budgets
- Fallback chains

### Infrastructure
- Docker for local development
- Cloudflare Pages (frontend hosting)
- Cloudflare Workers (backend hosting)
- Supabase (managed PostgreSQL)
- GitHub Actions for CI/CD

## Project Structure

```
webaura-growth-os/
├── src/
│   ├── frontend/          # React frontend application
│   │   ├── src/
│   │   │   ├── components/    # Reusable UI components
│   │   │   ├── hooks/         # Custom React hooks
│   │   │   ├── lib/           # Utilities and API client
│   │   │   ├── pages/         # Page components
│   │   │   ├── App.tsx        # Main app component
│   │   │   └── main.tsx       # Entry point
│   │   └── package.json
│   ├── backend/           # Cloudflare Workers backend
│   │   ├── src/
│   │   │   ├── lib/           # Shared utilities
│   │   │   ├── routes/        # API route handlers
│   │   │   ├── services/      # Business logic services
│   │   │   └── index.ts       # Entry point
│   │   └── package.json
│   ├── database/          # Database schema and migrations
│   │   ├── schema.sql       # Main schema
│   │   └── rls.sql          # Row Level Security policies
│   ├── shared/            # Shared types and utilities
│   └── agents/            # AI agent definitions
├── deployment/            # Deployment configurations
│   ├── docker-compose.yml # Local development stack
│   └── Dockerfile.*       # Service Dockerfiles
├── .github/workflows/     # CI/CD pipelines
├── docs/                  # Documentation
└── tests/                 # Test suites
```

## Getting Started

### Prerequisites

- Node.js 20+
- Docker & Docker Compose
- Supabase account (for production)
- Cloudflare account (for production)
- AI provider API keys (OpenAI, Anthropic, Google, etc.)

### Local Development

1. **Clone and navigate to the project**
   ```bash
   cd webaura-growth-os
   ```

2. **Copy environment variables**
   ```bash
   cp .env.example .env
   # Edit .env with your local values
   ```

3. **Start the development stack**
   ```bash
   cd deployment
   docker-compose up -d
   ```

4. **Run database migrations**
   ```bash
   # The schema will be auto-applied via docker-entrypoint-initdb.d
   # For manual migrations:
   psql -h localhost -U postgres -d webaura -f ../src/database/schema.sql
   psql -h localhost -U postgres -d webaura -f ../src/database/rls.sql
   ```

5. **Start frontend and backend**
   ```bash
   # Terminal 1 - Frontend
   cd src/frontend
   npm install
   npm run dev

   # Terminal 2 - Backend
   cd src/backend
   npm install
   npm run dev
   ```

6. **Access the application**
   - Frontend: http://localhost:5173
   - Backend API: http://localhost:8787/api/v1
   - Supabase Studio: http://localhost:54323 (if using Supabase CLI)

### Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `SUPABASE_URL` | Supabase project URL | Yes |
| `SUPABASE_ANON_KEY` | Supabase anonymous key | Yes |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role key | Yes |
| `JWT_SECRET` | Secret for JWT signing (32+ chars) | Yes |
| `OPENAI_API_KEY` | OpenAI API key | For AI features |
| `ANTHROPIC_API_KEY` | Anthropic API key | For AI features |
| `GOOGLE_AI_API_KEY` | Google AI API key | For AI features |
| `OPENROUTER_API_KEY` | OpenRouter API key | For AI features |
| `APP_URL` | Frontend URL | Yes |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID | For deployment |
| `CLOUDFLARE_API_TOKEN` | Cloudflare API token | For deployment |

## Database Schema

### Core Tables

- **tenants** - Business workspaces
- **users** - Platform users
- **memberships** - User-tenant relationships with roles
- **business_profiles** - Client business information
- **service_plans** - Subscription plans
- **subscriptions** - Tenant subscriptions
- **usage_records** - Resource usage tracking

### Integration Tables

- **integrations** - Configured integrations per tenant
- **connected_accounts** - OAuth connected accounts

### AI Tables

- **agent_definitions** - AI agent configurations
- **agent_runs** - Agent execution history

### CRM Tables

- **prospects** - Potential customers
- **contacts** - Contact persons
- **conversations** - Communication threads
- **messages** - Individual messages

### Content Tables

- **content_campaigns** - Marketing campaigns
- **content_items** - Individual content pieces

## API Endpoints

### Authentication
- `POST /api/v1/auth/register` - Register new user
- `POST /api/v1/auth/login` - Login
- `POST /api/v1/auth/refresh` - Refresh token
- `POST /api/v1/auth/switch-tenant` - Switch active tenant
- `GET /api/v1/auth/me` - Get current user

### Tenants
- `GET /api/v1/tenants` - Get current tenant
- `POST /api/v1/tenants` - Create tenant (platform admin)
- `PATCH /api/v1/tenants` - Update tenant
- `GET /api/v1/tenants/members` - List members
- `POST /api/v1/tenants/members` - Invite member
- `PATCH /api/v1/tenants/members/:id` - Update member
- `DELETE /api/v1/tenants/members/:id` - Remove member
- `GET /api/v1/tenants/business-profile` - Get business profile
- `POST /api/v1/tenants/business-profile` - Create/update business profile

### Integrations
- `GET /api/v1/integrations` - List integrations
- `POST /api/v1/integrations` - Create integration
- `GET /api/v1/integrations/:id` - Get integration
- `PATCH /api/v1/integrations/:id` - Update integration
- `DELETE /api/v1/integrations/:id` - Delete integration
- `GET /api/v1/integrations/accounts` - List connected accounts
- `POST /api/v1/integrations/accounts` - Connect account
- `DELETE /api/v1/integrations/accounts/:id` - Disconnect account
- `GET /api/v1/integrations/oauth/:provider/authorize` - Initiate OAuth
- `GET /api/v1/integrations/oauth/:provider/callback` - OAuth callback

### AI Agents
- `GET /api/v1/agents` - List agents
- `GET /api/v1/agents/:id` - Get agent
- `POST /api/v1/agents` - Create agent (platform admin)
- `POST /api/v1/agents/run` - Run agent
- `GET /api/v1/agents/runs` - List agent runs
- `GET /api/v1/agents/runs/:id` - Get agent run
- `GET /api/v1/agents/models` - List available models

### Prospects
- `GET /api/v1/prospects` - List prospects
- `POST /api/v1/prospects` - Create prospect
- `GET /api/v1/prospects/:id` - Get prospect
- `PATCH /api/v1/prospects/:id` - Update prospect
- `DELETE /api/v1/prospects/:id` - Delete prospect
- `GET /api/v1/prospects/contacts` - List contacts
- `POST /api/v1/prospects/contacts` - Create contact
- `GET /api/v1/prospects/conversations` - List conversations
- `POST /api/v1/prospects/conversations` - Create conversation
- `POST /api/v1/prospects/messages` - Send message
- `GET /api/v1/prospects/pipeline/summary` - Pipeline summary

### Content
- `GET /api/v1/content/campaigns` - List campaigns
- `POST /api/v1/content/campaigns` - Create campaign
- `GET /api/v1/content/items` - List content items
- `POST /api/v1/content/items` - Create content item
- `PATCH /api/v1/content/items/:id` - Update content item
- `POST /api/v1/content/items/:id/approve` - Approve content
- `POST /api/v1/content/items/:id/schedule` - Schedule content
- `GET /api/v1/content/calendar` - Content calendar

## Multi-Tenant Security

### Row Level Security (RLS)

All tenant-owned tables have RLS enabled with policies that ensure:

1. **Tenant Isolation**: Users can only access data belonging to their active tenant
2. **Role-based Access**: Different roles have different permissions within a tenant
3. **Membership Validation**: Access is granted only through valid, active memberships

### Implementation

```sql
-- Example RLS policy
CREATE POLICY "Tenants can view own prospects" ON prospects
  FOR SELECT USING (
    has_tenant_access(tenant_id)
  );
```

### Security Features

- JWT-based authentication with tenant context
- Encrypted token storage for OAuth credentials
- Short-lived access tokens with refresh rotation
- Audit logging for all sensitive operations
- Rate limiting on API endpoints
- Input validation with Zod schemas

## AI Agent System

### Available Agents

1. **Business Strategy Agent** - Understands business goals and priorities
2. **Market Research Agent** - Competitor and market analysis
3. **Prospecting Agent** - Discovers and qualifies prospects
4. **Sales Agent** - CRM management and follow-ups
5. **Content Strategy Agent** - Content calendars and campaigns
6. **Creative Agent** - Images, videos, captions, ad variations
7. **Social Media Agent** - Publishing and engagement monitoring
8. **Advertising Agent** - Campaign preparation and analysis
9. **Website & SEO Agent** - Audits and optimization
10. **Customer Success Agent** - Onboarding and reporting
11. **Analytics Agent** - Performance measurement
12. **Operations Supervisor** - Work assignment and monitoring

### Model Routing

The model router automatically selects the best model based on:
- Task category (classification, extraction, strategy, etc.)
- Provider health and availability
- Cost optimization
- Fallback chains for resilience

### Running an Agent

```bash
curl -X POST http://localhost:8787/api/v1/agents/run \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{
    "agentId": "uuid",
    "input": {"topic": "AI in marketing"},
    "options": {"modelId": "gpt-4o-mini"}
  }'
```

## Deployment

### Production Deployment

1. **Set up Supabase project**
   - Create new project
   - Run migrations: `supabase db push`
   - Configure Auth providers

2. **Set up Cloudflare**
   - Create Pages project for frontend
   - Create Workers project for backend
   - Configure KV namespace and D1 database

3. **Configure secrets**
   - Add all environment variables to Cloudflare and Supabase

4. **Deploy via GitHub Actions**
   - Push to main branch triggers deployment
   - Or manually run workflows

### Manual Deployment

```bash
# Frontend
cd src/frontend
npm run build
# Deploy dist/ to Cloudflare Pages

# Backend
cd src/backend
wrangler deploy --env production

# Database
supabase db push --project-ref <ref>
```

## Testing

### Running Tests

```bash
# Frontend tests
cd src/frontend
npm run test

# Backend tests
cd src/backend
npm run test

# E2E tests
npm run test:e2e
```

### Test Coverage

- Unit tests for utilities and hooks
- Integration tests for API endpoints
- RLS policy tests (negative cases)
- Agent execution tests
- Multi-tenant isolation tests

## Monitoring & Observability

- Structured logging in Cloudflare Workers
- Error tracking with Sentry
- Custom metrics for AI usage and costs
- Health check endpoints
- Integration status monitoring

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Run tests and linting
5. Submit a pull request

## License

Proprietary - WebAura / Navysky Innovations

## Support

For questions or issues, contact the WebAura team at support@webaura.co.zw