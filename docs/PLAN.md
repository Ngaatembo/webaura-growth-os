# WebAura Growth OS - working plan

Date: 2026-12-22, status updated 2026-12-23

## Status

Decided: D1, one deployment, each product a tenant, Groq with OpenRouter. Where the text below disagrees, this list is right.

- [x] Phase 0: runs locally without Docker
- [x] Phase 1: one data layer. D1 only; the old `TenantStore` was replaced because its raw `where` text could escape the tenant with an `OR`
- [x] Phase 2: agent runtime, tested against stand-ins for Groq and OpenRouter. Not yet run with the real keys. Web research tools are not wired up
- [x] Phase 3: WhatsApp outreach with checks, approval and delivery receipts, tested against a stand-in for WhatsApp. Not yet run against Meta. Owner alerts are not built
- [x] Email as the second channel, through the same checks and approval, tested against a stand-in for Resend. Not yet run against Resend. Replies are not read
- [ ] Prospect discovery with sources
- [ ] Phase 4: KwikQuote pilot
- [ ] Phase 5: production, see `deployment.md`

## Where this is going

From two videos the owner chose on 2026-12-23: one AI marketing team for a small business, instead of paying for n8n, HubSpot and a stack of others. The shape: departments of agents, a chief that sees everything, a loop that learns from results, and nothing public without approval.

| What they show | Today | Still needed |
|---|---|---|
| You approve before anything goes out | Works for WhatsApp and email | Posts, once they can be published |
| Follow-up so no lead goes cold | One message at a time | Timed sequences that stop on a reply or opt-out |
| Lead forms, scoring, booking | Prospects typed in by hand | A public form, scoring, a calendar connection |
| Morning brief, "waiting on you" | Counts on the dashboard | A daily summary sent to the owner |
| Chat with the AI marketing chief | 12 separate agents | One chat that reads the workspace and proposes work |
| Research and content plan | Agents without web access | Search client (OpenCode task 3) |
| Post to Facebook, Instagram, TikTok, YouTube | Drafts and calendar only | Publishing; each platform must approve our app |
| Google reviews and local ranking | Nothing | Google Business Profile access, which Google must grant |
| Blogs and website | Drafts only | A WordPress or site connection |
| Meta and Google ads | Nothing | Ad accounts and spending limits enforced in code |
| Which posts brought sales | Nothing | Needs publishing and payment data first |
| AI images, video, voice | Nothing | Paid per item; last |

Proposed order: follow-up sequences, lead form, morning brief, chat with the chief, then Facebook and Instagram publishing. The first four need no new outside account. Apply for Meta and Google access early, because the wait is theirs.

One engine runs all of it: the queue, the approvals and the audit trail that exist now. New departments are new operation types, not new tools. A drag-and-drop builder like n8n is not planned.

## What this is

A multi-tenant AI sales & marketing workforce: 12 agents (strategy, research,
prospecting, sales, content, ads, SEO, analytics...) plus CRM, content
publishing and integrations. The intent is one platform that serves KwikQuote
and any other product of ours, each as its own tenant.

## What we actually have (verified, not assumed)

Code:
- Hono API (`src/backend`) + React/Vite frontend (`src/frontend`)
- Tenant-scoped D1 helper (`src/backend/src/lib/d1.ts`) with tests
- Deterministic pipeline arithmetic (`src/backend/src/lib/pipeline.ts`) with tests
- Supabase-based routes and services from the earlier build

Keys (in Windows user env, applied to `.env` and `.dev.vars`):
- `GROQ_API_KEY`, `OPENROUTER_API_KEY` (LLMs)
- `TAVILY_API_KEY`, `BRAVE_SEARCH_API_KEY` (web research)
- `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`,
  `WHATSAPP_VERIFY_TOKEN`, `OWNER_NUMBERS` (WhatsApp Cloud API)

Missing:
- Supabase project keys
- Cloudflare account id / API token (needed to deploy to the internet)
- OpenAI / Anthropic / Gemini keys (the model router currently only knows these)
- Domain/DNS access decision

## Three decisions to make before more building

1. **Data layer: D1 or Supabase?**
   Recommendation: **D1**. It is Workers-native, runs locally with
   `wrangler dev` and no Docker, matches `wrangler.toml`, and the new
   `d1.ts` + tests already point that way. Supabase is the alternative but
   needs keys and a second platform. The current backend is half on Supabase,
   which is the main inconsistency in the repo.

2. **One deployment or one per product?**
   Recommendation: **one deployment, each product = a tenant**. KwikQuote,
   WebAura and the next product share the agent workforce and billing model;
   branding and data are per tenant.

3. **Which AI provider is the default?**
   Groq for fast/cheap routine work, OpenRouter for the long tail. The model
   router needs a Groq provider added; today its default (`gpt-4o-mini`) throws
   if `OPENAI_API_KEY` is absent.

## Phases

### Phase 0 - Local live (today)
- Backend on `wrangler dev` with local D1, frontend on `vite dev`
- Keys read from `.dev.vars`
- Log in, see dashboard, create a prospect
- Definition of done: app opens at `http://localhost:5173` and a prospect round-trips

### Phase 1 - One data layer
- Port Supabase routes (`auth`, `tenant`, `prospects`, `content`, `agents`,
  `integrations`) onto `TenantStore` (D1)
- Replace Supabase Auth with JWT auth already scaffolded in `auth.ts`
- Apply `schema.sql` to D1 (SQLite-compatible subset)
- Keep `rls-policies.test.sql` as the tenant-isolation reference

### Phase 2 - Agent runtime on real keys
- Add Groq provider to the model router; make the default model depend on
  available keys
- Run one agent end-to-end (e.g. Prospecting) with Tavily/Brave tools
- Log runs, tokens and cost per tenant

### Phase 3 - WhatsApp automation
- Outbound message templates (Cloud API)
- Inbound webhook verified with `WHATSAPP_VERIFY_TOKEN`, secured with `WHATSAPP_APP_SECRET`
- Route replies into prospects/conversations; owner alerts to `OWNER_NUMBERS`

### Phase 4 - KwikQuote pilot
- Create the KwikQuote tenant + business profile
- Run the prospecting -> content -> follow-up loop for a week
- Measure: leads contacted, replies, qualified, pipeline value

### Phase 5 - Production
- Cloudflare account + API token, KV/D1 ids in `wrangler.toml`
- Deploy frontend (Pages) + backend (Workers) + D1 + custom domain
- GitHub Actions secrets
- Blocked on: Cloudflare credentials and domain decision

## What I need from you

- Confirm the data layer (D1 recommended)
- Cloudflare account + API token when we go live on the internet
- Which product is the first tenant (KwikQuote?)
- Any Supabase keys that exist from yesterday
