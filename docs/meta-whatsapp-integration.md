# Meta and WhatsApp staging status

This note records the domain split and the remaining implementation work found while aligning the app with Meta.

## URL ownership

- Frontend origin: `https://growth.webaura.co.zw`
- Staging backend: `https://webaura-backend-staging.ngaatendwew.workers.dev`
- Meta WhatsApp callback: `https://webaura-backend-staging.ngaatendwew.workers.dev/api/v1/webhooks/whatsapp`

Keep the frontend origin in `APP_URL`, CORS, and user-facing app links. Keep OAuth redirects and Meta webhook callbacks on the backend host.

## Current source gap

The current Growth OS backend source has no `/api/v1/webhooks/whatsapp` route. Its JWT middleware protects every `/api/v1/*` route except auth, so a Meta webhook cannot rely on the current route setup. A Meta dashboard URL and subscription alone do not prove the deployed backend can receive events.

Before treating WhatsApp as production-ready, implement and deploy a public webhook route that:

1. Handles Meta's GET verification challenge using a Worker secret for the verify token.
2. Validates POST requests against `X-Hub-Signature-256` with the Meta app secret.
3. Maps the WhatsApp phone-number ID to the correct connected account and tenant.
4. Stores and processes inbound message/status events idempotently, then returns a successful response promptly.
5. Keeps secrets in Worker secret storage, never in source control or frontend code.

The generic OAuth callback in `src/backend/src/routes/integrations.ts` also uses a placeholder token exchange. It is not a working WhatsApp Business onboarding flow. Do not list the app as fully connected until the real callback/webhook path has been deployed and a message event is observed.

## Meta dashboard items

The staging app has its app domain and policy URLs set to the new frontend hostname. The current source does not yet provide a public data-deletion request page. Do not point Meta's Data Deletion URL to `/data-deletion` until a verified support contact and an implemented request-handling process are available; then publish and check the page while signed out.

The callback remains on the backend host above; changing the frontend hostname does not move the backend webhook callback. The app is still subject to Meta's review and publishing requirements before live customer traffic is available.
