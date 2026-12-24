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
| D1 | `webaura-growth-staging`, exists | `webaura-growth`, exists |
| Queue | `webaura-jobs-staging`, to be created | `webaura-jobs`, to be created |
| Worker | `webaura-backend-staging`, to be created | `webaura-backend`, exists |

Run these in `src/backend`. For production, replace `staging`.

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
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TENANT_ID` | No WhatsApp message is sent |
| `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` | WhatsApp delivery is never confirmed |
| `RESEND_API_KEY`, `EMAIL_TENANT_ID` | No email is sent |
| `RESEND_WEBHOOK_SECRET` | Email delivery, bounces and complaints are never recorded |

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
2. In the app, open Integrations and fill in *WhatsApp template*.
3. Point the Meta webhook at `https://<worker>/api/v1/webhooks/whatsapp`, field `messages`. A number has one webhook per app: if it already points at another Worker, moving it stops deliveries there.
4. Send the first message to your own number.

## Email

1. Create a Resend account and add a sending domain. Use a subdomain such as `mail.example.com`, so outreach cannot hurt the reputation of your normal mail. Resend shows the DNS records to add.
2. Create an API key with sending access only.
3. Set `PUBLIC_URL` in `wrangler.toml` to the Worker's own `https://` address. Unsubscribe links point there. While it is blank nothing is sent.
4. In Resend, add a webhook to `https://<worker>/api/v1/webhooks/resend` for the sent, delivered, delivery delayed, bounced, failed, suppressed and complained events. Its signing secret is `RESEND_WEBHOOK_SECRET`.
5. In the app, open Integrations and fill in *Email sender*. Replies go to the reply address, not into the app.
6. Send the first email to yourself. Check that it becomes *Delivered* and that the unsubscribe link works.

## Platform admin

Only SQL can grant it. It allows creating workspaces and setting AI budgets, not reading tenant data. Setting it back to 0 takes effect at once.

Name the exact account by id and email, so a typing mistake grants nobody. Never commit real values: this repository is public.

```bash
npx wrangler d1 execute WEBAURA_DB --remote --env staging --command "UPDATE users SET is_platform_admin = 1 WHERE id = '<user id>' AND lower(email) = '<email>' AND is_platform_admin = 0 RETURNING id, is_platform_admin"
```

One returned row means it worked. Reload the app, then create a workspace under *Workspaces*.

## Undo

`npx wrangler rollback --env production` restores the previous code. The migrations only add to the schema, so old code keeps working with them. To restore data, use D1 Time Travel.
