# WebAura Growth OS - System Architecture

## Overview

This document describes the technical architecture of WebAura Growth OS, a multi-tenant AI-powered marketing and sales platform.

## High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                        CLIENT APPLICATIONS                          │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌──────────┐  │
│  │ Web App     │  │ Mobile App  │  │ Admin Panel │  │ API      │  │
│  │ (React)     │  │ (Future)    │  │ (React)     │  │ Clients  │  │
│  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘  └────┬─────┘  │
└─────────┼────────────────┼────────────────┼─────────────┼────────┘
          │                │                │             │
          ▼                ▼                ▼             ▼
┌─────────────────────────────────────────────────────────────────────┐
│                      CLOUDFLARE EDGE NETWORK                        │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │                    CLOUDFLARE WORKERS                         │   │
│  │  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────────────┐    │   │
│  │  │ Auth    │ │ Tenant  │ │ Integ   │ │ AI Agents       │    │   │
│  │  │ API     │ │ API     │ │ API     │ │ Orchestrator    │    │   │
│  │  └────┬────┘ └────┬────┘ └────┬────┘ └────────┬────────┘    │   │
│  │       │           │           │              │             │   │
│  │       ▼           ▼           ▼              ▼             │   │
│  │  ┌─────────────────────────────────────────────────────┐   │   │
│  │  │              MODEL ROUTER SERVICE                    │   │   │
│  │  │  ┌────────┐ ┌────────┐ ┌────────┐ ┌────────────┐   │   │   │
│  │  │  │ OpenAI │ │Anthrpc │ │ Google │ │OpenRouter  │   │   │   │
│  │  │  └────────┘ └────────┘ └────────┘ └────────────┘   │   │   │
│  │  └─────────────────────────────────────────────────────┘   │   │
│  └─────────────────────────────────────────────────────────────┘   │
│                              │                                      │
│        ┌─────────────────────┼─────────────────────┐               │
│        ▼                     ▼                     ▼               │
│  ┌──────────┐          ┌──────────┐          ┌──────────┐        │
│  │ KV Store │          │ Queues   │          │Workflows │        │
│  │(Cache)   │          │(Async)   │          │(Durable) │        │
│  └──────────┘          └──────────┘          └──────────┘        │
└─────────────────────────────────────────────────────────────────────┘
          │                     │                     │
          ▼                     ▼                     ▼
┌─────────────────────────────────────────────────────────────────────┐
│                         EXTERNAL SERVICES                           │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐           │
│  │Supabase  │  │  AI      │  │  Social  │  │  Ad      │           │
│  │(Postgres │  │Providers │  │  Media   │  │  Platform│           │
│  │ + Auth)  │  │          │  │  APIs    │  │  APIs    │           │
│  └──────────┘  └──────────┘  └──────────┘  └──────────┘           │
└─────────────────────────────────────────────────────────────────────┘
```

## Component Details

### 1. Frontend (React + TypeScript)

**Technology Stack:**
- React 18 with TypeScript
- Vite for build tooling
- Tailwind CSS for styling
- TanStack Query for server state
- React Router v6 for navigation

**Key Features:**
- Responsive design (mobile-first)
- Component-based architecture
- Type-safe API client
- Authentication context
- Real-time updates via polling

**Pages:**
- Dashboard - KPIs, pipeline, activity feed
- Business Profile - Workspace settings, team management
- Integrations - OAuth connections, account management
- Prospects - CRM, pipeline, conversations
- Content Studio - Calendar, approval workflow
- AI Agents - Agent marketplace, run history
- Settings - Profile, notifications, security, appearance

### 2. Backend (Cloudflare Workers + Hono)

**Technology Stack:**
- Cloudflare Workers (edge runtime)
- Hono framework (fast, lightweight)
- TypeScript
- Zod for validation

**Architecture Patterns:**
- RESTful API design
- JWT-based authentication
- Middleware for auth, CORS, rate limiting
- Service layer for business logic
- Repository pattern for data access

**API Modules:**
- `/auth` - Registration, login, token refresh, tenant switching
- `/tenants` - Workspace management, members, business profiles
- `/integrations` - OAuth connections, account management
- `/agents` - Agent definitions, execution, model registry
- `/prospects` - CRM, contacts, conversations, pipeline
- `/content` - Campaigns, content items, calendar

### 3. Database (Supabase PostgreSQL)

**Multi-Tenant Design:**
- All tenant data scoped by `tenant_id`
- Row Level Security (RLS) on every tenant table
- Shared `users` table with `memberships` join table
- UUID primary keys for global uniqueness

**Core Tables:**
| Table | Purpose | RLS |
|-------|---------|-----|
| `tenants` | Business workspaces | Platform admin only |
| `users` | Platform users | Public read |
| `memberships` | User-tenant roles | Tenant members |
| `business_profiles` | Client business info | Tenant members |
| `integrations` | Configured integrations | Tenant members |
| `connected_accounts` | OAuth accounts | Tenant members |
| `prospects` | CRM prospects | Tenant members |
| `contacts` | Contact persons | Tenant members |
| `conversations` | Communication threads | Tenant members |
| `messages` | Individual messages | Tenant members |
| `content_campaigns` | Marketing campaigns | Tenant members |
| `content_items` | Content pieces | Tenant members |
| `agent_definitions` | AI agent configs | Platform admin |
| `agent_runs` | Execution history | Tenant members |
| `usage_records` | Resource tracking | Tenant members + system |

**Security Functions:**
- `current_tenant_id()` - Extract tenant from JWT
- `has_tenant_access(tenant_id)` - Validate membership
- `handle_updated_at()` - Auto-update timestamps

### 4. AI Infrastructure

**Model Router Service:**
- Provider abstraction layer
- Task-based model selection
- Health monitoring with fallback chains
- Cost tracking per tenant/agent
- Rate limit handling with backoff

**Supported Providers:**
- OpenAI (GPT-4o, GPT-4o-mini)
- Anthropic (Claude 3.5 Sonnet, Haiku)
- Google (Gemini 1.5 Pro)
- OpenRouter (multiple models)

**Agent System:**
- 12 specialized agent roles
- Defined input/output schemas
- Tool permissions per agent
- Execution history and audit trail
- Tenant-scoped memory

**Task Categories & Model Mapping:**
| Category | Preferred Models |
|----------|------------------|
| Classification | gpt-4o-mini, claude-3-haiku |
| Extraction | gpt-4o-mini, claude-3-haiku |
| Summarization | gpt-4o-mini, claude-3-haiku, gpt-4o |
| Content Generation | gpt-4o, claude-3-5-sonnet |
| Strategy | gpt-4o, claude-3-5-sonnet |
| Research | gpt-4o, claude-3-5-sonnet |
| Sales Messaging | gpt-4o, claude-3-5-sonnet |
| Ad Copy | gpt-4o, claude-3-5-sonnet |
| Image Analysis | gpt-4o, claude-3-5-sonnet, gemini-1.5-pro |

### 5. Integration Platform

**Connector Architecture:**
- Registry pattern for integrations
- OAuth 2.0 flow management
- Encrypted credential storage
- Webhook handling
- Rate limit tracking
- Health monitoring

**Supported Platforms:**
- **Social**: Facebook, Instagram, LinkedIn, Twitter/X, TikTok, Threads
- **Advertising**: Meta Ads, Google Ads, LinkedIn Ads, TikTok Ads
- **Analytics**: Google Analytics 4, Search Console, Google Business Profile
- **Communication**: WhatsApp Business, Email (SendGrid), Webhooks
- **CMS/E-commerce**: WordPress, WooCommerce, Shopify, Cloudflare

**Connection Flow:**
1. Admin creates integration config
2. User initiates OAuth via `/integrations/oauth/:provider/authorize`
3. Provider redirects to `/integrations/oauth/:provider/callback`
4. Tokens exchanged and stored (encrypted)
5. Integration status updated to `connected`
6. Background sync via queues/workflows

### 6. Background Processing

**Cloudflare Queues:**
- Async job processing
- Retry with exponential backoff
- Dead letter queue for failures
- Priority queues for urgent tasks

**Cloudflare Workflows:**
- Durable, long-running processes
- State persistence
- Human-in-the-loop approvals
- Scheduled executions

**Use Cases:**
- AI agent execution
- Content publishing
- Data synchronization
- Report generation
- Webhook processing

## Security Architecture

### Authentication
- JWT tokens with 7-day expiry
- Refresh token rotation
- Tenant context in token claims
- Platform admin role for system operations

### Authorization
- Role-based access control (RBAC)
- Row Level Security (RLS) at database level
- API-level permission checks
- Resource ownership validation

### Data Protection
- Encrypted OAuth tokens (AES-256)
- TLS everywhere
- Input validation (Zod)
- Output sanitization
- Audit logging

### Multi-Tenant Isolation
- Database-level RLS policies
- JWT-derived tenant context
- No tenant_id from client trusted
- Cross-tenant access attempts logged
- Automated security tests

## Deployment Architecture

### Environments
- **Local**: Docker Compose (PostgreSQL, Redis, Supabase local)
- **Staging**: Cloudflare Preview deployments
- **Production**: Cloudflare Pages + Workers

### CI/CD Pipeline
1. Lint & Type Check
2. Unit & Integration Tests
3. Build Artifacts
4. Deploy to Cloudflare (staging on PR, production on main)
5. Database Migrations
6. Health Checks
7. Notification

### Infrastructure as Code
- Wrangler.toml for Workers config
- Docker Compose for local
- GitHub Actions for CI/CD
- Supabase CLI for migrations

## Monitoring & Observability

### Logging
- Structured JSON logs
- Request/response correlation IDs
- Error tracking with context
- AI usage and cost logging

### Metrics
- API latency (p50, p95, p99)
- Error rates by endpoint
- AI token usage and costs
- Queue depth and processing time
- Active tenants and users

### Alerting
- Error rate thresholds
- Queue backlog alerts
- AI cost budget alerts
- Integration health checks
- Database performance

## Scalability Considerations

### Horizontal Scaling
- Cloudflare Workers auto-scale
- Supabase read replicas
- Queue consumers scale with load
- KV for distributed caching

### Database Optimization
- Proper indexing on tenant_id + common filters
- Connection pooling (Supabase)
- Partitioning for large tables (future)
- Materialized views for analytics

### Cost Optimization
- Model routing for cheapest viable model
- Caching frequent queries
- Batch processing for background jobs
- Efficient RLS policies

## Future Enhancements

1. **Real-time Updates**: WebSocket support for live dashboards
2. **Advanced Analytics**: ClickHouse for event analytics
3. **Plugin System**: Custom integrations and agents
4. **White-labeling**: Custom domains and branding
5. **Mobile App**: React Native client
6. **Marketplace**: Third-party agent/integration store