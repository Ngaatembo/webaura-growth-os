# Deployment

Nothing deploys on push. Use the **CI** workflow's *Run workflow* button and choose staging or production, or run the commands below.

## Before the first production deploy

1. **Stop other deployments to `webaura-backend`.** On 2026-12-23 code that is not in this repository was deployed to that Worker. This deploy replaces it. Compare the two first.
2. Back up D1 (below).
3. Upgrade to Workers Paid. Password hashing needs more CPU than the free plan's 10 ms per request.
4. Try staging first.

Everyone has to log in again after the switch: old tokens carry no session.

## Resources

| Resource | Staging | Production |
|---|---|---|
| D1 | `webaura-growth-staging`, to be created | `webaura-growth`, exists |
| Queue | `webaura-jobs-staging`, to be created | `webaura-jobs`, to be created |
| Worker | `webaura-backend-staging`, to be created | `webaura-backend`, exists |

Run these in `src/backend`. For production, replace `staging`; the database already exists there.

```bash
npx wrangler d1 create webaura-growth-staging
```

Put the printed id in `wrangler.toml` as `database_id` under `[[env.staging.d1_databases]]`.

```bash
npx wrangler queues create webaura-jobs-staging
```

## Secrets

Set each with `npx wrangler secret put NAME --env staging`. Meanings are in `src/backend/.dev.vars.example`.

| Secret | Without it |
|---|---|
| `JWT_SECRET` | Nobody can log in |
| `TOKEN_ENCRYPTION_KEY` | Accounts cannot be connected |
| `GROQ_API_KEY`, `OPENROUTER_API_KEY` | One missing: every draft needs manual review. Both: no drafts |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TENANT_ID` | Nothing is sent |
| `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` | Delivery is never confirmed |

## Deploy

```bash
npx wrangler d1 export webaura-growth --remote --output ../../backup.sql
```

Keep that file out of git. It holds customer data.

```bash
(cd ../frontend && npm ci && npm run build)
```

```bash
npx wrangler d1 migrations apply WEBAURA_DB --remote --env staging
```

```bash
npx wrangler deploy --env staging
```

`/health` answers `ok` only when the database is reachable and migrated.

## WhatsApp

1. In Meta, create a template with two body variables: the first name, then the message. Example: `Hello {{1}}, {{2}}`. Wait for approval.
2. In the app, add an integration with provider `whatsapp` and config `{"template_name": "...", "template_language": "en"}`.
3. Point the Meta webhook at `https://<worker>/api/v1/webhooks/whatsapp`, field `messages`. A number has one webhook per app: if it already points at another Worker, moving it stops deliveries there.
4. Send the first message to your own number.

## Platform admin

Only SQL can grant it:

```bash
npx wrangler d1 execute webaura-growth --remote --command "UPDATE users SET is_platform_admin = 1 WHERE email = 'you@example.com'"
```

## Undo

`npx wrangler rollback --env production` restores the previous code. The migrations only add to the schema, so old code keeps working with them. To restore data, use D1 Time Travel.
