import type { Capability, TenantRole } from './permissions';
import type { TenantStore } from './d1';

// Queue messages carry ids only. The consumer reloads everything through a
// TenantStore, so a message can never smuggle in another tenant's data.
export type Job =
  | { type: 'agent.run'; tenantId: string; id: string }
  | { type: 'operation.verify'; tenantId: string; id: string }
  | { type: 'operation.execute'; tenantId: string; id: string };

export interface Env {
  WEBAURA_DB: D1Database;
  JOBS: Queue<Job>;

  ENVIRONMENT?: string;
  APP_URL?: string;
  SYSTEM_MONTHLY_AI_BUDGET_USD?: string;
  DEFAULT_TENANT_MONTHLY_AI_BUDGET_USD?: string;

  // Secrets (wrangler secret put ... / .dev.vars)
  JWT_SECRET: string;
  TOKEN_ENCRYPTION_KEY?: string;
  GROQ_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  WHATSAPP_TOKEN?: string;
  WHATSAPP_PHONE_NUMBER_ID?: string;
  WHATSAPP_APP_SECRET?: string;
  WHATSAPP_VERIFY_TOKEN?: string;

  // The single tenant allowed to use the WHATSAPP_* credentials above.
  WHATSAPP_TENANT_ID?: string;
  WHATSAPP_API_VERSION?: string;

  RESEND_API_KEY?: string;
  RESEND_WEBHOOK_SECRET?: string;
  // The single tenant allowed to use the RESEND_* credentials above.
  EMAIL_TENANT_ID?: string;
  // Where this Worker is reachable from outside; unsubscribe links point here.
  PUBLIC_URL?: string;
}

export interface SessionUser {
  id: string;
  email: string;
  sessionId: string;
  isPlatformAdmin: boolean;
}

export interface TenantContext {
  id: string;
  role: TenantRole;
  store: TenantStore;
  can(capability: Capability): boolean;
}

export type AppEnv = {
  Bindings: Env;
  Variables: { user: SessionUser; tenant: TenantContext };
};
