# WebAura Growth OS

One platform that runs AI-assisted sales and marketing for several businesses. Each business is a tenant with its own data, team, AI budget and approvals.

## What works today

- Accounts, workspaces, invitations and roles
- Prospects, contacts with recorded consent, conversations
- Content drafts, approval and calendar
- 12 AI agents that answer in structured JSON, run in the background and stay inside a budget
- **WhatsApp and email outreach, end to end**: an agent drafts, code and a second AI model check, a person approves, it is sent once, and the provider's own receipt confirms delivery. Tested against stand-ins; not yet run against Meta or Resend

Not built yet: publishing to social networks, advertising, prospect discovery, connecting accounts through OAuth, billing. The API answers `501` or leaves them out rather than pretending.

## Layout

| Path | What it is |
|---|---|
| `src/backend` | Cloudflare Worker (Hono): API, queue consumer, scheduled sweeper |
| `src/backend/migrations` | The D1 schema. Add files, never edit applied ones |
| `src/backend/test` | Tests, run inside the Workers runtime against a real D1 |
| `src/backend/legacy` | Old Supabase-era services, not compiled, kept to port from |
| `src/frontend` | React app, served by the same Worker |
| `docs` | [Architecture](docs/architecture.md), [API](docs/api-reference.md), [deployment](docs/deployment.md), [audit](docs/AUDIT.md), [plan](docs/PLAN.md), [OpenCode tasks](docs/opencode-tasks.md) |

## Run it locally

Needs Node 22. No Docker and no Cloudflare account.

```bash
cd src/backend && npm ci && cp .dev.vars.example .dev.vars
```

Fill in at least `JWT_SECRET` and `TOKEN_ENCRYPTION_KEY`, then:

```bash
npm run dev
```

In a second terminal:

```bash
cd src/frontend && npm ci && npm run dev
```

Open http://localhost:5173.

## Check a change

```bash
cd src/backend && npm run typecheck && npm test
```

```bash
cd src/frontend && npm run build
```
