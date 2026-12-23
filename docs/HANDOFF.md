# WebAura Growth OS - handoff

Repository: `C:\Users\Kamuriwo\Downloads\webaura-growth-os`
Related reference apps: `C:\Users\Kamuriwo\kwikquote-agents`, `C:\Users\Kamuriwo\WebAura-Projects\webaura-sales-`

## What this is

A multi-tenant AI sales and marketing platform for WebAura, KwikQuote and client businesses. The long-term target is Cloudflare-native: Workers, D1, KV, R2, Queues, Workflows.

## Current stack (as found)

- **Backend:** Hono 3 on Workers, TypeScript, routes in `src/backend/src/routes/`, services in `src/backend/src/services/`.
- **Frontend:** React 18 + Vite + Tailwind, `src/frontend/`.
- **Data (originally):** Supabase (Postgres) via `src/backend/src/lib/supabase.ts` and `src/frontend/src/lib/supabase.ts`.
- **Data (target):** Cloudflare D1. Migration in progress.

## Cloudflare resources (created 2026-12-23)

```
D1 database:  webaura-growth  -> d70ce8aa-d2af-4581-8097-49d80f130ede
KV namespace: WEBAURA_KV      -> a58fde96b05940e2a26fcf5f7a5d0288
```

Bound in `src/backend/wrangler.toml`. The D1 schema is applied: 17 tables
(tenants, users, memberships, business_profiles, service_plans, subscriptions,
usage_records, integrations, connected_accounts, agent_definitions, agent_runs,
prospects, contacts, conversations, messages, content_campaigns, content_items).

## State

| Area | Status |
|---|---|
| D1 schema | Done: `src/database/schema_d1.sql`, applied to production D1 |
| Tenant-scoped data access | Done: `src/backend/src/lib/d1.ts` (`TenantStore`), tested |
| Pipeline arithmetic | Done: `src/backend/src/lib/pipeline.ts`, tested |
| Backend routes | Still on Supabase - not migrated |
| Auth | Still Supabase Auth - must be replaced |
| Frontend | Still calls the Supabase-based API |
| Deployment | Not deployed |

Tests: `node --test tests/d1.test.ts tests/pipeline.test.ts` (8 passing).

## Rules for whoever continues

- Every query must be tenant-scoped (`TenantStore`), never filtered only in the frontend.
- Never print, commit or copy secret values. Use `wrangler secret put` or `.dev.vars` (gitignored).
- The browser may only hold public keys (Supabase anon key at most), never service-role keys.
- Do not delete or overwrite existing Supabase data until a backup and rollback exist.
- Do not claim an integration works because code exists. State the verification level.

## Environment variables (names only)

Server: `JWT_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (until removed), `WEBAURA_DB` (D1 binding).
Providers already configured on this PC: `GROQ_API_KEY`, `TAVILY_API_KEY`, `BRAVE_SEARCH_API_KEY`, WhatsApp variables.

## Next steps, in order

1. Port `src/backend/src/routes/prospects.ts` to `TenantStore` (start with list + pipeline summary).
2. Replace Supabase Auth in `src/backend/src/routes/auth.ts` with our own password hashing and JWT (PBKDF2 + `hono/jwt` already imported).
3. Port remaining routes: tenant, content, integrations, agents.
4. Point the frontend at the Worker API and remove `src/frontend/src/lib/supabase.ts`.
5. Deploy the backend Worker and the frontend to Cloudflare.
6. Add real tests for each migrated route.

## Useful commands

```powershell
node --test tests/d1.test.ts tests/pipeline.test.ts
npx wrangler d1 execute webaura-growth --remote --command "SELECT name FROM sqlite_master WHERE type='table'"
npx wrangler deploy          # from src/backend
```
