# API reference

Base path `/api/v1`. JSON in and out. Top-level request keys may be `camelCase` or `snake_case`; responses use column names. Send `Authorization: Bearer <token>`.

Errors look like `{"error": "message", "code": "OPTIONAL_CODE"}`. A record in another workspace answers `404`, the same as one that does not exist.

Lists take `limit` (max 100) and `offset`. `status=all` means no filter.

`Idempotency-Key` (8 to 128 characters) works on `/agents/run` and `/outreach/drafts`: the same key returns the same run.

## Roles

| | owner | admin | manager | employee | approver |
|---|---|---|---|---|---|
| Workspace, members, integrations | ✓ | ✓ | | | |
| Write CRM and content, run agents | ✓ | ✓ | ✓ | ✓ | |
| Delete prospects and campaigns | ✓ | ✓ | ✓ | | |
| Approve | ✓ | ✓ | ✓ | | ✓ |
| Read the audit trail | ✓ | ✓ | ✓ | | |

Managers and approvers cannot approve an operation they requested or edited.

## Accounts

| Route | Body |
|---|---|
| `POST /auth/register` | `email, password, firstName, lastName, tenantName?` |
| `POST /auth/login` | `email, password` |
| `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me` | |
| `POST /auth/switch-tenant` | `tenantId` |
| `PATCH /auth/profile` | `firstName, lastName` |
| `POST /auth/password` | `currentPassword, newPassword` |
| `POST /auth/invitations/:id/accept` | |

## Workspace

| Route | Notes |
|---|---|
| `GET`, `PATCH /tenants` | Current workspace, profile and members |
| `POST /tenants`, `PUT /tenants/:id/ai-budget` | Platform admin only. Budget body: `monthlyUsd` |
| `GET`, `POST /tenants/business-profile` | |
| `GET`, `POST /tenants/members`, `PATCH`, `DELETE /tenants/members/:id` | Invited people must accept |
| `GET /tenants/ai-usage`, `GET /tenants/audit`, `GET /dashboard/stats` | |

## CRM

| Route | Notes |
|---|---|
| `GET`, `POST /prospects`, `GET`, `PATCH`, `DELETE /prospects/:id` | `search`, `status` |
| `GET /prospects/pipeline/summary` | |
| `GET`, `POST /prospects/contacts`, `PATCH /prospects/contacts/:id` | Phones in international format. A new number or email clears consent for it |
| `POST /prospects/contacts/:id/consent` | `whatsappOptIn, emailOptIn, source, doNotContact` |
| `GET`, `POST /prospects/conversations`, `GET /prospects/conversations/:id` | |
| `POST /prospects/messages` | Logs a message; sends nothing |

## Content

`/content/campaigns`, `/content/items`, `/content/calendar`. Items start as `draft`. `POST /content/items/:id/approve` and `/schedule` move them on; an edit returns them to `draft`. Nothing is published yet.

## Agents

| Route | Notes |
|---|---|
| `GET /agents`, `GET /agents/:id`, `GET /agents/models` | Only models that can be called now |
| `POST /agents/run` | `agentId, input, options?`. Answers `202`; poll the run |
| `GET /agents/runs`, `GET /agents/runs/:id` | |

## Outreach

| Route | Body |
|---|---|
| `POST /outreach/drafts` | `contactId, goal, channel?` (`whatsapp` or `email`). Answers `202` with a run |
| `GET /operations`, `GET /operations/:id` | Filters: `status`, `run_id`, `contact_id` |
| `POST /operations/:id/approve` | `payloadHash` of the version you read |
| `POST /operations/:id/reject` | `reason?` |
| `POST /operations/:id/revise` | `text, subject?`. Checks start again |
| `POST /operations/:id/recheck` | |
| `POST /operations/:id/resolve` | `note`. Accepts a message only the AI reviewer doubted |

## Integrations

`/integrations`, `/integrations/:id`, `/integrations/accounts`. Tokens are encrypted and never returned. `/integrations/oauth/*` and `/integrations/:id/sync` answer `501`.

`GET`, `POST /webhooks/whatsapp` are for Meta. Posts need a valid `X-Hub-Signature-256`. `POST /webhooks/resend` needs valid `svix-*` headers.

`GET /unsubscribe/:id` shows a page and changes nothing; `POST` opts the recipient out. Both are public.
