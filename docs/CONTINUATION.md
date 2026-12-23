# Continuation state

Date: 2026-12-23. Session context was exhausted mid-port. Nothing is half-applied: the
last verified state is typecheck exit 0, 21 tests passing, frontend build passing.

## Verified last state

- Backend `tsc --noEmit`: exit 0.
- `node --test tests/d1.test.ts tests/pipeline.test.ts tests/prospect-service.test.ts tests/passwords.test.ts tests/token-crypto.test.ts tests/tenant-isolation.test.ts`: 21 pass.
- Frontend `npm run build`: passes.
- Recovery branch `recovery/2026-12-23` holds all uncommitted work.

## Remaining work, in order

1. **Route ordering first.** In `src/backend/src/routes/prospects.ts`, `GET /:id` is registered
   before `/contacts`, `/conversations` and `/messages`, so those paths are captured as an id.
   Move the static routes above `/:id` (the same bug was fixed in `integrations.ts` and `agents.ts`).
2. **Port the six handlers** (`GET/POST /contacts`, `GET/POST /conversations`, `GET /conversations/:id`,
   `POST /messages`) from Supabase to D1, using the tenant guard pattern already in the file.
3. **OAuth callback** in `src/backend/src/routes/integrations.ts` still imports Supabase and has no real
   token exchange. Needs provider app credentials before it can be implemented honestly.
4. **Remove `src/backend/src/lib/supabase.ts`** only after steps 1-3 (and any other imports) are gone.
5. **CI**: `.github/workflows/ci-cd.yml` calls `npm run lint`, `test`, `build`, `db:migrate`, which do not
   exist in either `package.json`. Either add real scripts or rewrite the workflow for D1.
6. **Frontend end-to-end login** has not been verified in a browser. The page serves and CORS passes.

## Rules to keep

- Never overwrite uncommitted work; another agent has edited this repo concurrently.
- Do not deploy or touch production data without approval.
- Do not claim an integration works until a live request proves it.
