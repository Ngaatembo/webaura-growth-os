# WebAura Growth OS - audit

Date: 2026-12-22. Repository: `C:\Users\Kamuriwo\Downloads\webaura-growth-os`.

## Inventory

```
src/backend/     Hono API (TypeScript)
  src/index.ts, routes/{auth,tenant,integrations,agents,prospects,content}.ts
  src/services/{agent-definitions,benchmark-service,connector-registry,e2e-workflow,integration-service,model-router,workflow-service}.ts
  src/lib/supabase.ts
  wrangler.toml
src/frontend/    React + Vite + Tailwind
  src/pages/{Login,Register,Dashboard,Tenant,Integrations,Prospects,Content,Agents,Settings}.tsx
  src/hooks/useAuth.tsx, src/lib/{api,supabase}.ts
src/database/    schema.sql, rls.sql, migrations/002_workflows_and_approvals.sql
tests/           rls-policies.test.sql
deployment/      docker-compose.yml
.github/workflows/ci-cd.yml
```

## Findings

1. **Two data architectures at once.** The backend talks to Supabase
   (`src/backend/src/lib/supabase.ts`, `@supabase/supabase-js` in `package.json`),
   while `wrangler.toml` declares D1 (`WEBAURA_DB`), KV and Workers AI. Neither
   `index.ts` nor the routes bind D1 - the Worker is deployed next to a
   Postgres/Supabase dependency it does not own.
2. **The frontend also embeds Supabase** (`src/frontend/src/lib/supabase.ts`).
   A browser Supabase client means the anon key is public by design; it must
   never be the service-role key. This needs checking before any deploy.
3. **`wrangler.toml` has placeholder ids** (`your-kv-namespace-id`,
   `your-database-id`), so the Worker cannot be deployed as-is.
4. **Script typo:** `"tail": "wrail tail"` in `src/backend/package.json` (should be `wrangler tail`).
5. **Almost no tests.** Only `tests/rls-policies.test.sql`. The service layer
   (model-router, workflows, connectors) has no automated tests.
6. **Useful reusable pieces exist**: `model-router.ts`, `connector-registry.ts`,
   `workflow-service.ts`, `agent-definitions.ts`, `e2e-workflow.ts` and the
   `schema.sql` + `rls.sql` business model.
7. **Old toolchain**: Hono 3, Vite 5, React 18, wrangler 3. Current versions are higher; not urgent, but pin deliberately.

## Credential inventory (names only, no values)

| Provider | Variable | Where | Configured? |
|---|---|---|---|
| Groq | `GROQ_API_KEY` | Windows user env | yes |
| Tavily | `TAVILY_API_KEY` | Windows user env | yes |
| Brave | `BRAVE_SEARCH_API_KEY` | Windows user env | yes |
| WhatsApp | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `OWNER_NUMBERS` | Windows user env | yes |
| Meta app | `META_APP_ID`, `META_APP_SECRET` | Meta dashboard (not on the PC) | partially |
| Supabase | `SUPABASE_URL`, `SUPABASE_*_KEY` | not found on this machine | no |
| Gemini | `GEMINI_API_KEY` | not set (Google asked for billing) | no |
| OpenRouter | `OPENROUTER_API_KEY` | not set | no |

No secret values were printed or copied.

## Recommendation

Do not rebuild this repo from scratch, and do not pretend it is Cloudflare-native yet.
The pragmatic path:

1. Decide the data layer: Supabase (fast, but not Cloudflare-native, needs credentials) or D1 (matches `wrangler.toml` and the reference app).
2. Port the reusable services (`model-router`, `connector-registry`, `workflow-service`) onto that decision.
3. Fix `wrangler.toml` ids and the `wrail` typo.
4. Add tests for the model router and workflow service before wiring any UI.
5. Keep the Supabase service-role key server-side only; the browser gets the anon key at most.

## Next highest-value task

Resolve finding 1: choose the data layer and make the backend consistent with it.
Until that is decided, every other feature sits on two foundations.

## Decision and progress (2026-12-23)

- **Decision: D1.** The backend will move off Supabase onto Cloudflare D1.
- Cloudflare resources created: D1 `webaura-growth` (`d70ce8aa-d2af-4581-8097-49d80f130ede`) and KV `WEBAURA_KV` (`a58fde96b05940e2a26fcf5f7a5d0288`). `src/backend/wrangler.toml` now binds both.
- Implemented: `src/backend/src/lib/d1.ts` (`TenantStore`, all queries tenant-bound) and `src/backend/src/lib/pipeline.ts` (pipeline arithmetic). Tests: `tests/d1.test.ts`, `tests/pipeline.test.ts` - 8 passing.
- **New blocker found:** `src/database/schema.sql` is PostgreSQL, not SQLite: `CREATE EXTENSION "uuid-ossp"`, `UUID` columns with `uuid_generate_v4()`, `JSONB`, and Postgres RLS policies (`src/database/rls.sql`). It cannot run on D1. The schema must be translated to SQLite/D1 (`TEXT` ids, `TEXT` JSON, no extensions) before any data migration.
- Next: translate the schema to D1, then port routes (`prospects` first), then auth (Supabase Auth must be replaced).

