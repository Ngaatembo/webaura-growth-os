# Tasks for OpenCode

One task per branch, started from `claude/d1-foundation` or whatever it was merged into. Two tasks marked *serial* must not run at the same time.

**Rules for every task**

- Edit only the files listed. If another file must change, stop and say why.
- Never edit an applied migration, `src/lib/d1.ts`, `src/lib/auth.ts`, `src/services/operations.ts` or `src/services/model-router.ts`.
- Reach tenant data only through `TenantStore`. No new raw SQL.
- Report only what happened. No fake data, no success message without a success.
- Do not deploy, run remote migrations, change secrets or commit `.dev.vars`.
- Done means `npm run typecheck && npm test` in `src/backend` and `npm run build` in `src/frontend` pass, with the output pasted in the pull request.

## 1. Contacts on the prospect page

- **Edit:** `src/frontend/src/pages/ProspectsPage.tsx`. **Create:** `src/frontend/src/components/ContactList.tsx`.
- **Behaviour:** open a prospect and list, add and edit its contacts; record WhatsApp and email consent, each with a source; mark "do not contact". Clearing that mark is only shown to owner, admin, manager and approver.
- **Contracts:** `POST /prospects/contacts`, `PATCH /prospects/contacts/:id`, `POST /prospects/contacts/:id/consent` as in `docs/api-reference.md`. Phones need a country code; show the API's error text.
- **Tests:** build passes; screenshots of add, edit and consent against a local backend.
- **Do not touch:** the backend, `OutreachPage.tsx`, `lib/api.ts`.

## 2. Lint setup for the frontend

- **Edit:** `src/frontend/package.json`, `package-lock.json`. **Create:** `src/frontend/eslint.config.js`. Source files only for real lint errors.
- **Behaviour:** `npm run lint` works with a supported ESLint version, TypeScript and the React hooks rules, and passes with no warnings.
- **Contracts:** no change in behaviour; no rule disabled for a whole file.
- **Tests:** `npm run lint` and `npm run build`.
- **Do not touch:** the backend, CI. *Serial with task 1.*

## 3. Prospect discovery search client

- **Create:** `src/backend/src/services/web-search.ts`, `src/backend/test/web-search.test.ts`.
- **Behaviour:** `searchWeb(env, { query, limit })` returns `{ title, url, snippet, provider }[]`. Use Tavily, then Brave if Tavily is missing or fails. Time out after 15 seconds. Throw `AppError(503, ..., 'SEARCH_UNAVAILABLE')` when neither works. Drop results that are not `http(s)`, and duplicates by URL.
- **Contracts:** take the keys as `env: { TAVILY_API_KEY?: string; BRAVE_SEARCH_API_KEY?: string }`. Call `fetch` directly so tests can stub it as in `test/helpers.ts`. Never log a key or put one in an error.
- **Tests:** both providers, fallback, timeout, malformed answers, no keys.
- **Do not touch:** `types.ts`, `agent-definitions.ts`, routes. Wiring it to the prospecting agent, with source links and a review step before anything is saved, is a separate task for the lead.

## 4. Invitations in the interface

- **Edit:** `src/frontend/src/components/Layout.tsx`, `src/frontend/src/hooks/useAuth.tsx`.
- **Behaviour:** when `user.invitations` is not empty, show who invited the user and an Accept button that calls `POST /auth/invitations/:id/accept`, stores the returned token and shows the new workspace.
- **Contracts:** clear the query cache whenever the token changes, exactly as `switchTenant` does. Otherwise one workspace's data shows in another.
- **Tests:** build passes; screenshots of the notice and the workspace after accepting.
- **Do not touch:** pages, the backend.

## 5. Port the benchmark service

- **Create:** `src/backend/src/services/benchmark.ts`, `src/backend/test/benchmark.test.ts`. **Delete:** `src/backend/legacy/benchmark-service.ts` once done.
- **Behaviour:** run a fixed set of prompts against named models and report success, latency and cost.
- **Contracts:** call models only through `ModelRouter.complete` with `modelId`, so budgets apply. Stop at the first `BUDGET_EXCEEDED`. No route.
- **Tests:** stub `fetch`; cover success, failure and the budget stop.
- **Do not touch:** the router.

## Kept by the lead

OAuth connections, message channels, follow-up sequences, content publishing, and everything in the rules' "never edit" list: they decide what may leave the system.
