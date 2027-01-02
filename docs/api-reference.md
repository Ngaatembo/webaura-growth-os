# WebAura Growth OS - API Reference

## Base URL
- **Staging**: `https://webaura-backend-staging.ngaatendwew.workers.dev/api/v1`
- **Local**: `http://localhost:8787/api/v1`

## Authentication

All API endpoints (except `/auth/*`) require a JWT token in the Authorization header:

```
Authorization: Bearer <token>
```

The token contains:
- `sub`: User ID
- `email`: User email
- `tenant_id`: Active tenant ID
- `role`: User role in tenant

### Token Refresh
Tokens expire after 7 days. Use `/auth/refresh` to get a new token.

## Error Format

```json
{
  "error": "Error message",
  "code": "ERROR_CODE",
  "details": {}
}
```

Common HTTP status codes:
- `200` - Success
- `201` - Created
- `400` - Bad Request
- `401` - Unauthorized
- `403` - Forbidden
- `404` - Not Found
- `500` - Internal Server Error

---

## Authentication Endpoints

### Register
```
POST /auth/register
```

**Request:**
```json
{
  "email": "user@example.com",
  "password": "securepassword123",
  "firstName": "John",
  "lastName": "Doe",
  "tenantName": "Acme Inc",
  "tenantSlug": "acme-inc"
}
```

**Response:**
```json
{
  "token": "eyJ...",
  "user": {
    "id": "uuid",
    "email": "user@example.com",
    "firstName": "John",
    "lastName": "Doe",
    "tenantId": "uuid",
    "role": "owner",
    "memberships": []
  }
}
```

### Login
```
POST /auth/login
```

**Request:**
```json
{
  "email": "user@example.com",
  "password": "securepassword123"
}
```

**Response:** Same as register.

### Refresh Token
```
POST /auth/refresh
```
Requires valid (possibly expired) token in Authorization header.

### Switch Tenant
```
POST /auth/switch-tenant
```

**Request:**
```json
{
  "tenantId": "uuid"
}
```

### Get Current User
```
GET /auth/me
```

---

## Tenant Endpoints

### Get Current Tenant
```
GET /tenants
```

**Response:**
```json
{
  "tenant": { "id", "name", "slug", "business_type", "industry", "website", "created_at" },
  "businessProfile": { ... } | null,
  "members": [{ "id", "role", "status", "user": { "id", "email", "first_name", "last_name", "avatar_url" } }]
}
```

### Create Tenant (Platform Admin)
```
POST /tenants
```

**Request:**
```json
{
  "name": "Acme Inc",
  "slug": "acme-inc",
  "businessType": "agency",
  "industry": "Marketing",
  "website": "https://acme.com"
}
```

### Update Tenant
```
PATCH /tenants
```

### Business Profile
```
GET /tenants/business-profile
POST /tenants/business-profile
```

### Members
```
GET /tenants/members
POST /tenants/members
PATCH /tenants/members/:id
DELETE /tenants/members/:id
```

**Invite Member Request:**
```json
{
  "email": "newuser@example.com",
  "role": "manager"
}
```

---

## Integration Endpoints

### List Integrations
```
GET /integrations
```

### Get Integration
```
GET /integrations/:id
```

### Create Integration
```
POST /integrations
```

**Request:**
```json
{
  "provider": "facebook",
  "providerType": "social",
  "name": "Facebook Page",
  "config": {}
}
```

### Update Integration
```
PATCH /integrations/:id
```

### Delete Integration
```
DELETE /integrations/:id
```

### Connected Accounts
```
GET /integrations/accounts
POST /integrations/accounts
DELETE /integrations/accounts/:id
```

**Connect Account Request:**
```json
{
  "integrationId": "uuid",
  "accountId": "123456789",
  "accountName": "Acme Facebook Page",
  "accountEmail": "admin@acme.com",
  "accessToken": "EAAB...",
  "refreshToken": "EAAB...",
  "expiresAt": "2024-12-31T23:59:59Z",
  "scopes": ["pages_show_list", "pages_manage_posts"]
}
```

### OAuth Flow
```
GET /integrations/oauth/:provider/authorize?integration_id=uuid
GET /integrations/oauth/:provider/callback?code=...&state=...
```

Supported providers: `facebook`, `instagram`, `linkedin`, `twitter`, `tiktok`, `google`, `google_ads`, `meta_ads`, `shopify`, `wordpress`

---

## AI Agent Endpoints

### List Models
```
GET /agents/models
```

### List Agents
```
GET /agents
```

### Get Agent
```
GET /agents/:id
```

### Create Agent (Platform Admin)
```
POST /agents
```

### Run Agent
```
POST /agents/run
```

**Request:**
```json
{
  "agentId": "uuid",
  "input": { "topic": "AI in marketing" },
  "options": {
    "modelId": "gpt-4o-mini",
    "maxTokens": 2000,
    "temperature": 0.7
  }
}
```

**Response:**
```json
{
  "run": {
    "id": "uuid",
    "output": { ... },
    "usage": { "promptTokens": 150, "completionTokens": 500, "totalTokens": 650 },
    "cost": 0.0012,
    "durationMs": 2340
  }
}
```

### List Agent Runs
```
GET /agents/runs?limit=50&offset=0
```

### Get Agent Run
```
GET /agents/runs/:id
```

---

## Prospect Endpoints

### List Prospects
```
GET /prospects?status=qualified&limit=50&offset=0
```

### Get Prospect
```
GET /prospects/:id
```

### Create Prospect
```
POST /prospects
```

**Request:**
```json
{
  "name": "John Smith",
  "company": "Acme Corp",
  "website": "https://acme.com",
  "industry": "SaaS",
  "source": "linkedin",
  "leadScore": 75,
  "estimatedValue": 50000,
  "notes": "Decision maker interested in automation"
}
```

### Update Prospect
```
PATCH /prospects/:id
```

### Delete Prospect
```
DELETE /prospects/:id
```

### Contacts
```
GET /prospects/contacts?prospect_id=uuid
POST /prospects/contacts
```

### Conversations
```
GET /prospects/conversations?prospect_id=uuid
POST /prospects/conversations
GET /prospects/conversations/:id
```

### Messages
```
POST /prospects/messages
```

**Request:**
```json
{
  "conversationId": "uuid",
  "type": "outbound",
  "direction": "outgoing",
  "content": "Hello John, following up...",
  "metadata": {}
}
```

### Pipeline Summary
```
GET /prospects/pipeline/summary
```

---

## Content Endpoints

### Campaigns
```
GET /content/campaigns?status=active
POST /content/campaigns
GET /content/campaigns/:id
PATCH /content/campaigns/:id
DELETE /content/campaigns/:id
```

### Content Items
```
GET /content/items?campaign_id=uuid&status=approved&platform=linkedin
POST /content/items
GET /content/items/:id
PATCH /content/items/:id
DELETE /content/items/:id
```

**Create Content Item:**
```json
{
  "campaignId": "uuid",
  "title": "Q4 Marketing Trends",
  "content": "Full content here...",
  "contentType": "post",
  "platform": "linkedin",
  "status": "draft",
  "scheduledAt": "2024-12-25T10:00:00Z"
}
```

### Approve Content
```
POST /content/items/:id/approve
```

### Schedule Content
```
POST /content/items/:id/schedule
```
```json
{
  "scheduledAt": "2024-12-25T10:00:00Z"
}
```

### Content Calendar
```
GET /content/calendar?start_date=2024-12-01&end_date=2024-12-31
```

---

## Pagination

List endpoints support:
- `limit` (default: 50, max: 100)
- `offset` (default: 0)

Response includes pagination info:
```json
{
  "data": [...],
  "pagination": {
    "limit": 50,
    "offset": 0,
    "total": 123
  }
}
```

---

## Rate Limiting

- Default: 100 requests/minute per IP
- Authenticated: 500 requests/minute per user
- AI endpoints: 20 requests/minute per user

Headers:
```
X-RateLimit-Limit: 500
X-RateLimit-Remaining: 499
X-RateLimit-Reset: 1703980800
```

---

## Webhooks

The current backend source does not expose a webhook receiver route. Do not configure a WhatsApp callback against this API until a public route is implemented and deployed. The source also does not yet provide a public data-deletion request page; see the staging status note before changing that Meta URL.

For WhatsApp, the required staging callback URL is `https://webaura-backend-staging.ngaatendwew.workers.dev/api/v1/webhooks/whatsapp`. The source still needs Meta GET challenge verification, POST signature validation, tenant/account mapping, and idempotent event processing before that callback can be considered operational. See [Meta and WhatsApp staging status](meta-whatsapp-integration.md).

---

## SDK Examples

### JavaScript/TypeScript
```typescript
const API_URL = 'https://webaura-backend-staging.ngaatendwew.workers.dev/api/v1';

async function api(endpoint, options = {}) {
  const token = localStorage.getItem('auth_token');
  const res = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      ...options.headers,
    },
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

// Usage
const user = await api('/auth/me');
const prospects = await api('/prospects?status=qualified');
const run = await api('/agents/run', {
  method: 'POST',
  body: JSON.stringify({ agentId: 'uuid', input: { topic: 'test' } }),
});
```

### cURL
```bash
# Login
curl -X POST https://webaura-backend-staging.ngaatendwew.workers.dev/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"user@example.com","password":"password123"}'

# Use token
TOKEN="eyJ..."
curl -H "Authorization: Bearer $TOKEN" \
  https://webaura-backend-staging.ngaatendwew.workers.dev/api/v1/prospects
```

---

## Changelog

### v1.0.0 (2024-12-22)
- Initial API release
- Auth, Tenants, Integrations, Agents, Prospects, Content endpoints
- Multi-tenant RLS security
- AI model routing with cost tracking