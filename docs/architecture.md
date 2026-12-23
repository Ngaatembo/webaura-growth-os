# Architecture

Everything runs on Cloudflare: one Worker serves the React app and the API, consumes a queue and runs a sweeper every five minutes. D1 is the only database.

```
browser ──> Worker ──> D1
              │  ▲
              ▼  │
            Queue (webaura-jobs)     Cron, every 5 min ──> sweeper
              │
              ├─> Groq / OpenRouter
              └─> WhatsApp Cloud API, Resend ──signed webhook──> Worker
```

No KV, R2 or Workflows binding exists because nothing needs one yet. Add R2 with the first uploaded asset.

## Tenant isolation

Four layers, each enough to stop a mistake in the others:

1. **Request.** The token names a user, a session and a tenant. Membership and role are read from D1 on every request.
2. **`TenantStore`** (`src/lib/d1.ts`). Binds `tenant_id` in every statement. Tables, columns and operators come from a registry; there is no way to pass SQL.
3. **Database triggers.** A row cannot refer to another tenant's row, or change tenant.
4. **Jobs** carry a tenant and an id only. The consumer reloads the row through that tenant's store.

`test/isolation.test.ts` attacks every record route from a second tenant and fails if a new route is not covered.

A few queries use SQL directly: identity (`auth.ts`, `tenant.ts`), budgets, and the sweeper, which reads ids across tenants. Keep that list short.

## AI spending

`model_executions` has one row per provider call. Inserting it reserves the most the call could cost; finishing it records the real cost. Triggers refuse a reservation that would pass the tenant's or the platform's monthly limit, so parallel calls cannot overshoot together.

- A missing or malformed limit means zero.
- A timeout is charged at the reserved maximum, because the provider may have charged us.
- Prices in `model-router.ts` must be at or above the real price. The Groq figures come from third-party trackers and need checking against Groq's own page.

The router picks by task, only among providers that have a key and are not failing. It retries once on 429, 5xx and network errors, then falls back. A named model is never swapped for another.

## External actions

Anything that leaves the system is an `operation`:

```
DRAFT -> CHECKING -> VERIFIED -> APPROVED -> EXECUTED -> CONFIRMED
              └-> NEEDS_REVIEW      (also REJECTED, FAILED)
```

The database enforces the order and logs every step:

| State | Requires |
|---|---|
| VERIFIED | Deterministic checks passed |
| APPROVED | A named person, bound to the hash of the exact content |
| EXECUTED | An id from the provider |
| CONFIRMED | The provider itself reporting delivery |

**Verification.** `checks.ts` covers required fields, a current phone number or email address, consent for that channel, the approved sender, opt-out, duplicates, length, placeholders, and that every number and link appears in the supplied facts. Nobody can overrule a failed check. Then a model from a *different family* than the author judges meaning. It sees the facts and the message, not who wrote it or why. No clean pass means a person decides and leaves a note.

**Sending.** A worker claims the operation before calling the provider, and all checks run again. If the outcome is unclear, the operation goes to a person and is never resent automatically. Both providers echo the operation id in their receipts, so a lost response can still be settled. Resend also gets it as an idempotency key, so even a person's second try within 24 hours cannot send twice.

**Two channels, one person.** Consent is per channel and belongs to the address: a new address needs new consent. Opting out covers both channels and every contact that shares the number or email. It happens through STOP on WhatsApp, the unsubscribe link, or a spam complaint. A dead email address ends email consent only. A message on either channel counts for the three-day pause.

**Why Resend and not Cloudflare.** Cloudflare Email Service supports transactional email only. Resend allows outreach, but only to people who opted in: no cold email and no bought lists.

## Agents

Definitions live in `agent-definitions.ts`. An agent gets a read-only `AgentStore` limited to its declared tables. Its only effect is a draft operation. The `tools` listed are intentions; none is wired up, and the prompt says so.
