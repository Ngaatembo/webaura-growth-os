import { env as bindings } from 'cloudflare:test';
import { vi } from 'vitest';
import { app } from '../src/index';
import { handleQueue } from '../src/jobs';
import type { Env, Job } from '../src/lib/types';

// Jobs are captured instead of delivered, so each test decides when they run.
export const jobs: Job[] = [];

export const env: Env = {
  WEBAURA_DB: bindings.WEBAURA_DB,
  JOBS: { send: async (job: Job) => void jobs.push(job) } as unknown as Queue<Job>,
  JWT_SECRET: 'test-secret-test-secret-test-secret-1234',
  TOKEN_ENCRYPTION_KEY: btoa('0123456789abcdef0123456789abcdef'),
  SYSTEM_MONTHLY_AI_BUDGET_USD: '100',
  DEFAULT_TENANT_MONTHLY_AI_BUDGET_USD: '5',
  GROQ_API_KEY: 'test-groq',
  OPENROUTER_API_KEY: 'test-openrouter',
  WHATSAPP_TOKEN: 'test-wa',
  WHATSAPP_PHONE_NUMBER_ID: '1000',
  WHATSAPP_APP_SECRET: 'test-app-secret',
  WHATSAPP_VERIFY_TOKEN: 'test-verify',
  RESEND_API_KEY: 'test-resend',
  RESEND_WEBHOOK_SECRET: `whsec_${btoa('resend-signing-secret')}`,
  PUBLIC_URL: 'https://app.test',
};

export const db = env.WEBAURA_DB;

export async function call(method: string, path: string, token?: string | null, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const response = await app.fetch(
    new Request(`http://test${path.startsWith('/api') ? path : `/api/v1${path}`}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    }),
    env,
  );
  const text = await response.text();
  try {
    return { status: response.status, body: JSON.parse(text) };
  } catch {
    return { status: response.status, body: text };
  }
}

let counter = 0;
export interface Account {
  token: string;
  userId: string;
  tenantId: string;
  email: string;
}

export async function newOwner(name = 'Acme'): Promise<Account> {
  const email = `user${++counter}-${crypto.randomUUID().slice(0, 8)}@example.com`;
  const { status, body } = await call('POST', '/auth/register', null, { email, password: 'correct horse', firstName: 'Test', lastName: 'User', tenantName: name }, { 'CF-Connecting-IP': email });
  if (status !== 201) throw new Error(JSON.stringify(body));
  return { token: body.token, userId: body.user.id, tenantId: body.user.tenantId, email };
}

export async function addMember(owner: Account, role: string): Promise<Account> {
  const email = `member${++counter}-${crypto.randomUUID().slice(0, 8)}@example.com`;
  const registered = await call('POST', '/auth/register', null, { email, password: 'correct horse', firstName: 'Team', lastName: 'Member' }, { 'CF-Connecting-IP': email });
  const invited = await call('POST', '/tenants/members', owner.token, { email, role });
  const accepted = await call('POST', `/auth/invitations/${invited.body.member.id}/accept`, registered.body.token);
  if (accepted.status !== 200) throw new Error(JSON.stringify([registered, invited, accepted]));
  return { token: accepted.body.token, userId: accepted.body.user.id, tenantId: owner.tenantId, email };
}

// Runs captured jobs, including the ones they create, until none are left.
export async function drain(): Promise<{ retried: number }> {
  let retried = 0;
  while (jobs.length) {
    const body = jobs.shift()!;
    const message = { id: 'm', timestamp: new Date(), body, attempts: 1, ack() {}, retry() { retried++; } };
    await handleQueue({ queue: 'test', messages: [message], ackAll() {}, retryAll() {} } as unknown as MessageBatch<Job>, env);
  }
  return { retried };
}

export type Handler = (url: string, body: any, init: RequestInit) => Response | Promise<Response>;

// Every outside call goes through here; an unexpected host fails the test.
export function stubFetch(handlers: Record<string, Handler>) {
  const calls: { host: string; url: string; body: any; headers: any }[] = [];
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const { host } = new URL(input);
    const body = init.body ? JSON.parse(init.body as string) : null;
    calls.push({ host, url: input, body, headers: init.headers });
    const handler = handlers[host];
    if (!handler) throw new Error(`Unexpected request to ${host}`);
    return handler(input, body, init);
  });
  return calls;
}

export const GROQ = 'api.groq.com';
export const OPENROUTER = 'openrouter.ai';
export const GRAPH = 'graph.facebook.com';
export const RESEND = 'api.resend.com';

export const chat = (content: unknown, usage: object = { prompt_tokens: 100, completion_tokens: 50 }, finish = 'stop') =>
  Response.json({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) }, finish_reason: finish }], usage });
