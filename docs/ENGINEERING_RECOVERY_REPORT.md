# Engineering recovery report - WebAura Growth OS

Date: 2026-12-23
Repository: `C:\Users\Kamuriwo\Downloads\webaura-growth-os`
Recovery branch: `recovery/2026-12-23` (created from `main`; 28 uncommitted entries preserved)

## Verified environment facts

- Backend: Hono 3 Worker, TypeScript (`src/backend/src/index.ts`).
- Frontend: React + Vite + Tailwind (`src/frontend/`).
- Data: originally Supabase/Postgres (`src/backend/src/lib/supabase.ts`, `src/database/schema.sql`), now being moved to Cloudflare D1 (`src/backend/wrangler.toml`, `src/backend/src/lib/d1.ts`).
- D1 `webaura-growth` exists with the translated schema applied (17 tables, `src/database/schema_d1.sql`).
- KV `WEBAURA_KV` bound.

## Problems discovered

| # | Problem | Evidence |
|---|---|---|
| 1 | Two data architectures (Supabase Postgres + D1) | `lib/supabase.ts` vs `wrangler.toml` D1 binding |
| 2 | Postgres-only schema cannot run on D1 | `schema.sql`: `uuid-ossp`, `UUID`, `JSONB` |
| 3 | Integration tokens stored base64, not encrypted | `routes/integrations.ts` connect-account (pre-fix) |
| 4 | OAuth token exchange was mocked | `exchangeCodeForTokens` returned fake tokens |
| 5 | Route shadowing: `/accounts` and `/runs` captured by `/:id` | live 500s before fix |
| 6 | Model registry hardcodes outdated ids | `routes/agents.ts` `MODEL_REGISTRY`, `TASK_MODEL_MAPPING` |
| 7 | Router requested JSON output without instructing JSON | Groq error `'messages' must contain the word 'json'` |
| 8 | CI references scripts that do not exist | `ci-cd.yml` (`npm run lint/test/build/db:migrate`) vs `package.json` |
| 9 | No route, auth or frontend tests | only `tests/rls-policies.test.sql` existed |
| 10 | CORS origins hardcoded | `src/backend/src/index.ts` |

## Changes implemented

- `src/backend/src/lib/d1.ts` - tenant-scoped `TenantStore` (identifier validation, tenant binding).
- `src/backend/src/lib/pipeline.ts` - deterministic pipeline arithmetic.
- `src/backend/src/services/prospect-service.ts` - D1 prospect list/summary.
- `src/backend/src/lib/passwords.ts` - PBKDF2-SHA256 hashing and constant-time verification.
- `src/backend/src/lib/token-crypto.ts` - AES-GCM credential encryption.
- `src/backend/src/routes/auth.ts` - rewritten on D1 + JWT (no Supabase Auth).
- `src/backend/src/routes/{tenant,content,integrations,agents,prospects}.ts` - major paths moved to D1.
- `src/backend/src/services/model-router.ts` - Groq adapter; JSON-mode prompt fix.
- `src/backend/src/index.ts` - CORS from `ALLOWED_ORIGINS`.
- `src/database/schema_d1.sql` - SQLite/D1 schema.
- `docs/AUDIT.md`, `docs/HANDOFF.md` - prior findings.

## Tests actually executed

| Check | Command | Result |
|---|---|---|
| Backend typecheck | `npx tsc --noEmit -p tsconfig.json` | **PASS** (exit 0) |
| Unit + security tests | `node --test tests/*.test.ts` (6 files) | **PASS** 21/21 |
| Frontend production build | `npm run build` | **PASS** (dist built, 322.58 kB JS) |
| Live D1 CRUD (deployed Worker) | prospect create/get/patch/delete | **PASS** (201/200/200/200, 404 after) |

No failures remain in the checks above.

## Security fixes

- FIXED AND TESTED: password hashing (PBKDF2, salted, cost stored per hash).
- FIXED AND TESTED: AES-GCM encryption for provider tokens; API returns `[REDACTED]`.
- FIXED AND TESTED: tenant-scoped queries and joins; two-tenant isolation test (`tests/tenant-isolation.test.ts`).
- FIXED: mock OAuth exchange removed (it no longer stores fake credentials).
- FIXED: configurable CORS allow-list.

## Remaining risks

- `lib/supabase.ts` still exists and some endpoints (contacts, conversations, messages, OAuth authorize/callback) still use it.
- One admin identity per workspace; no invite-based user onboarding in the frontend yet.
- No login rate limiting in this backend.
- OAuth token exchange not implemented.
- JWT stored client-side by `hooks/useAuth.tsx` (not line-reviewed here) - XSS exposure to review.
- CI workflow is not runnable against this repo.

## Integration status

| Integration | Status |
|---|---|
| Groq (models) | VERIFIED (successful run, usage recorded) |
| OpenAI / Anthropic / Google / OpenRouter | IMPLEMENTED BUT NOT VERIFIED (no keys configured) |
| Meta / TikTok / LinkedIn / Google OAuth | NOT IMPLEMENTED (exchange missing) |
| Supabase | legacy - being retired |

## Database migration status

- D1 schema: applied (17 tables). Data: no Supabase data migrated.
- Postgres/Supabase: untouched, no data deleted.

## Deployment readiness

Not production-ready. Backend and frontend Workers were deployed during this session and respond, but auth/tenant hardening is incomplete and CI is not usable.

## Blocked / approvals needed

- Per-provider OAuth exchange: provider app credentials.
- Production data migration: approval and a backup plan.
- Any further Cloudflare deployment in this recovery pass: not performed (outside the permitted actions).

## Classification summary

- VERIFIED: D1 schema, deployed Workers, auth/tenant/content/prospect/agent paths, Groq run.
- FIXED AND TESTED: password hashing, token encryption, tenant isolation, route shadowing.
- IMPLEMENTED BUT NOT VERIFIED: multi-provider model routing, frontend end-to-end login.
- BLOCKED: OAuth exchange (credentials), live tenant create with `platform_admin`.
- NOT IMPLEMENTED: social publishing connectors, knowledge institute, full CI.
