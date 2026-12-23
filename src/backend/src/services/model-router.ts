import { now } from '../lib/d1';
import { AppError } from '../lib/http';
import type { Env } from '../lib/types';

export type TaskType = 'reasoning' | 'drafting' | 'review';
export type Provider = 'groq' | 'openrouter';

export interface ModelSpec {
  id: string;
  provider: Provider;
  model: string;
  name: string;
  // Models that share weights share blind spots, so a reviewer must come from a
  // different family than the author, not merely from a different provider.
  family: string;
  // Listed in order of preference per task: position in MODELS breaks ties.
  tasks: readonly TaskType[];
  contextWindow: number;
  // USD per million tokens, which is the same number as micro-USD per token.
  // Used to reserve budget, so these must never be lower than the real price.
  inputPrice: number;
  outputPrice: number;
}

export const MODELS: readonly ModelSpec[] = [
  {
    id: 'groq/gpt-oss-120b',
    provider: 'groq',
    model: 'openai/gpt-oss-120b',
    name: 'GPT-OSS 120B (Groq)',
    family: 'gpt-oss',
    tasks: ['reasoning', 'drafting', 'review'],
    contextWindow: 131_072,
    inputPrice: 0.35,
    outputPrice: 0.75,
  },
  {
    id: 'openrouter/llama-3.3-70b',
    provider: 'openrouter',
    model: 'meta-llama/llama-3.3-70b-instruct',
    name: 'Llama 3.3 70B (OpenRouter)',
    family: 'llama',
    tasks: ['reasoning', 'drafting', 'review'],
    contextWindow: 131_072,
    inputPrice: 0.6,
    outputPrice: 0.9,
  },
  {
    id: 'openrouter/gpt-oss-120b',
    provider: 'openrouter',
    model: 'openai/gpt-oss-120b',
    name: 'GPT-OSS 120B (OpenRouter)',
    family: 'gpt-oss',
    tasks: ['reasoning', 'drafting', 'review'],
    contextWindow: 131_072,
    inputPrice: 0.3,
    outputPrice: 0.75,
  },
  {
    id: 'groq/gpt-oss-20b',
    provider: 'groq',
    model: 'openai/gpt-oss-20b',
    name: 'GPT-OSS 20B (Groq)',
    family: 'gpt-oss',
    tasks: ['drafting'],
    contextWindow: 131_072,
    inputPrice: 0.2,
    outputPrice: 0.4,
  },
];

const ENDPOINTS: Record<Provider, string> = {
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
};

const REQUEST_TIMEOUT_MS = 60_000;
const MAX_RETRY_WAIT_MS = 5_000;
const FAILURES_TO_OPEN = 3;
const OPEN_SECONDS = 60;
// Bad credentials or an empty balance will not fix themselves in a minute.
const OPEN_SECONDS_ACCOUNT = 15 * 60;
// Chat templates add tokens we do not see in the messages.
const PROMPT_OVERHEAD_TOKENS = 512;

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CompletionRequest {
  tenantId: string;
  runId?: string | null;
  purpose: string;
  taskType: TaskType;
  messages: ChatMessage[];
  maxTokens: number;
  temperature?: number;
  json?: boolean;
  // Use exactly this model. No silent substitution.
  modelId?: string;
  excludeFamilies?: string[];
  // Upper bound for this call including retries and fallbacks.
  maxCostMicroUsd?: number;
  timeoutMs?: number;
}

export interface CompletionResult {
  content: string;
  model: ModelSpec;
  truncated: boolean;
  promptTokens: number;
  completionTokens: number;
  costMicroUsd: number;
}

export class ModelUnavailableError extends AppError {
  constructor(message: string) {
    super(503, message, 'MODEL_UNAVAILABLE');
  }
}

export class BudgetExceededError extends AppError {
  constructor(message: string) {
    super(402, message, 'BUDGET_EXCEEDED');
  }
}

type CallFailure = {
  ok: false;
  kind: 'timeout' | 'network' | 'http' | 'bad_response';
  httpStatus?: number;
  message: string;
  retryAfterMs?: number;
  // Known usage, if the provider reported any.
  costMicroUsd?: number;
};
type CallSuccess = {
  ok: true;
  content: string;
  truncated: boolean;
  promptTokens: number;
  completionTokens: number;
  costMicroUsd: number;
  costSource: 'provider' | 'catalog' | 'worst_case';
};

function apiKey(env: Env, provider: Provider): string | undefined {
  return (provider === 'groq' ? env.GROQ_API_KEY : env.OPENROUTER_API_KEY)?.trim() || undefined;
}

// A missing or malformed limit means zero, so a typo stops spending rather than
// removing the limit.
export function usdToMicro(value: string | undefined): number {
  const usd = value?.trim() ? Number(value) : 0;
  return Number.isFinite(usd) && usd > 0 ? Math.floor(usd * 1_000_000) : 0;
}

export const currentPeriod = () => now().slice(0, 7);

export async function ensureBudgets(env: Env, tenantId: string, period = currentPeriod()): Promise<void> {
  const db = env.WEBAURA_DB;
  const override = await db.prepare('SELECT ai_monthly_budget_micro_usd AS b FROM tenants WHERE id = ?').bind(tenantId).first<{ b: number | null }>();
  if (!override) throw new Error('Unknown tenant');
  const upsert = db.prepare(
    `INSERT INTO budget_periods (scope, period, limit_micro_usd) VALUES (?, ?, ?)
     ON CONFLICT (scope, period) DO UPDATE SET limit_micro_usd = excluded.limit_micro_usd
     WHERE limit_micro_usd <> excluded.limit_micro_usd`,
  );
  await db.batch([
    upsert.bind('system', period, usdToMicro(env.SYSTEM_MONTHLY_AI_BUDGET_USD)),
    upsert.bind(`tenant:${tenantId}`, period, override.b ?? usdToMicro(env.DEFAULT_TENANT_MONTHLY_AI_BUDGET_USD)),
  ]);
}

export class ModelRouter {
  constructor(private readonly env: Env) {}

  private async openProviders(): Promise<Map<string, string>> {
    const { results } = await this.env.WEBAURA_DB.prepare('SELECT provider, open_until FROM provider_health WHERE open_until > ?')
      .bind(now())
      .all<{ provider: string; open_until: string }>();
    return new Map(results.map((row) => [row.provider, row.open_until]));
  }

  // Only models that can be called right now: key present, provider not failing.
  async availableModels(): Promise<ModelSpec[]> {
    const open = await this.openProviders();
    return MODELS.filter((spec) => apiKey(this.env, spec.provider) && !open.has(spec.provider));
  }

  async providerStatus(): Promise<{ provider: Provider; configured: boolean; available: boolean; retry_at: string | null }[]> {
    const open = await this.openProviders();
    return (Object.keys(ENDPOINTS) as Provider[]).map((provider) => {
      const configured = Boolean(apiKey(this.env, provider));
      return { provider, configured, available: configured && !open.has(provider), retry_at: open.get(provider) ?? null };
    });
  }

  async complete(request: CompletionRequest): Promise<CompletionResult> {
    const available = await this.availableModels();
    const candidates = available.filter((spec) =>
      request.modelId
        ? spec.id === request.modelId && !request.excludeFamilies?.includes(spec.family)
        : spec.tasks.includes(request.taskType) && !request.excludeFamilies?.includes(spec.family),
    );
    if (!candidates.length) {
      throw new ModelUnavailableError(request.modelId ? `Model is not available: ${request.modelId}` : `No model is available for ${request.taskType}`);
    }

    // Every token is at least one byte, so the byte length is a safe upper bound.
    const promptBound = new TextEncoder().encode(JSON.stringify(request.messages)).length + PROMPT_OVERHEAD_TOKENS;
    let spent = 0;
    let budgetError: BudgetExceededError | null = null;
    let lastFailure: string | null = null;
    const skipped = new Set<Provider>();

    for (const spec of candidates) {
      if (skipped.has(spec.provider)) continue;
      if (promptBound + request.maxTokens > spec.contextWindow) {
        lastFailure ??= 'Prompt is too long for the available models';
        continue;
      }
      const worstCase = Math.ceil(promptBound * spec.inputPrice + request.maxTokens * spec.outputPrice);

      for (let attempt = 0; attempt < 2; attempt++) {
        if (request.maxCostMicroUsd !== undefined && spent + worstCase > request.maxCostMicroUsd) {
          budgetError ??= new BudgetExceededError('This run would exceed its cost limit');
          break;
        }
        let executionId: string;
        try {
          executionId = await this.reserve(request, spec, worstCase);
        } catch (error) {
          if (!(error instanceof BudgetExceededError)) throw error;
          budgetError = error;
          break;
        }

        const started = Date.now();
        const result = await this.call(spec, request, worstCase);
        const cost = result.ok
          ? result.costMicroUsd
          : (result.costMicroUsd ?? (result.kind === 'http' ? 0 : worstCase));
        spent += cost;
        await this.settle(executionId, result, cost, Date.now() - started);

        if (result.ok) {
          await this.recordSuccess(spec.provider);
          return { content: result.content, model: spec, truncated: result.truncated, promptTokens: result.promptTokens, completionTokens: result.completionTokens, costMicroUsd: spent };
        }

        lastFailure = `${spec.id}: ${result.message}`;
        const status = result.httpStatus ?? 0;
        const accountProblem = status === 401 || status === 402 || status === 403;
        const transient = result.kind === 'network' || status === 429 || status >= 500;
        // A 4xx about the request itself says nothing about the provider's health.
        if (accountProblem || transient || result.kind === 'timeout') {
          const opened = await this.recordFailure(spec.provider, result.message, accountProblem);
          if (opened) {
            skipped.add(spec.provider);
            break;
          }
        }
        if (!transient || attempt > 0) break;
        const wait = result.retryAfterMs ?? 250 + Math.floor(Math.random() * 500);
        if (wait > MAX_RETRY_WAIT_MS) break;
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }
    if (budgetError) throw budgetError;
    throw new ModelUnavailableError(`All models failed. Last error: ${lastFailure}`);
  }

  private async reserve(request: CompletionRequest, spec: ModelSpec, worstCase: number): Promise<string> {
    const id = crypto.randomUUID();
    const period = currentPeriod();
    await ensureBudgets(this.env, request.tenantId, period);
    try {
      await this.env.WEBAURA_DB.prepare(
        `INSERT INTO model_executions (id, tenant_id, run_id, purpose, task_type, provider, model, period, reserved_micro_usd, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(id, request.tenantId, request.runId ?? null, request.purpose, request.taskType, spec.provider, spec.id, period, worstCase, now())
        .run();
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('TENANT_BUDGET_EXCEEDED')) throw new BudgetExceededError('Monthly AI budget for this workspace is used up');
      if (message.includes('SYSTEM_BUDGET_EXCEEDED')) throw new BudgetExceededError('Monthly AI budget for the platform is used up');
      throw error;
    }
    return id;
  }

  private async settle(id: string, result: CallSuccess | CallFailure, cost: number, durationMs: number): Promise<void> {
    const source = result.ok ? result.costSource : result.costMicroUsd !== undefined ? 'provider' : cost ? 'worst_case' : 'none';
    await this.env.WEBAURA_DB.prepare(
      `UPDATE model_executions SET status = ?, cost_micro_usd = ?, cost_source = ?, prompt_tokens = ?, completion_tokens = ?, duration_ms = ?, error = ?, completed_at = ?
       WHERE id = ? AND status = 'reserved'`,
    )
      .bind(
        result.ok ? 'succeeded' : result.kind === 'timeout' ? 'timeout' : 'failed',
        cost,
        source,
        result.ok ? result.promptTokens : 0,
        result.ok ? result.completionTokens : 0,
        durationMs,
        result.ok ? null : result.message.slice(0, 300),
        now(),
        id,
      )
      .run();
  }

  private async recordSuccess(provider: Provider): Promise<void> {
    await this.env.WEBAURA_DB.prepare(
      'UPDATE provider_health SET consecutive_failures = 0, open_until = NULL, updated_at = ? WHERE provider = ? AND consecutive_failures > 0',
    )
      .bind(now(), provider)
      .run();
  }

  // Returns true when the provider is now out of rotation.
  private async recordFailure(provider: Provider, message: string, accountProblem: boolean): Promise<boolean> {
    const until = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();
    const row = await this.env.WEBAURA_DB.prepare(
      `INSERT INTO provider_health (provider, consecutive_failures, open_until, last_error, updated_at) VALUES (?1, 1, ?2, ?3, ?4)
       ON CONFLICT (provider) DO UPDATE SET
         consecutive_failures = consecutive_failures + 1,
         open_until = CASE WHEN ?2 IS NOT NULL THEN ?2 WHEN consecutive_failures + 1 >= ?5 THEN ?6 ELSE open_until END,
         last_error = ?3, updated_at = ?4
       RETURNING open_until`,
    )
      .bind(provider, accountProblem ? until(OPEN_SECONDS_ACCOUNT) : null, message.slice(0, 300), now(), FAILURES_TO_OPEN, until(OPEN_SECONDS))
      .first<{ open_until: string | null }>();
    return Boolean(row?.open_until && row.open_until > now());
  }

  private async call(spec: ModelSpec, request: CompletionRequest, worstCase: number): Promise<CallSuccess | CallFailure> {
    const body: Record<string, unknown> = {
      model: spec.model,
      messages: request.messages,
      temperature: request.temperature ?? 0.3,
      [spec.provider === 'groq' ? 'max_completion_tokens' : 'max_tokens']: request.maxTokens,
    };
    if (request.json) body.response_format = { type: 'json_object' };
    if (spec.provider === 'openrouter') {
      // OpenRouter resells many hosts at different prices. Refuse any host that
      // costs more than we reserved for, or that ignores our parameters.
      body.provider = { max_price: { prompt: spec.inputPrice, completion: spec.outputPrice }, require_parameters: true };
    }

    let response: Response;
    let data: any;
    try {
      response = await fetch(ENDPOINTS[spec.provider], {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey(this.env, spec.provider)}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(request.timeoutMs ?? REQUEST_TIMEOUT_MS),
      });
      const text = await response.text();
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      return { ok: false, kind: timedOut ? 'timeout' : 'network', message: timedOut ? 'Timed out' : 'Network error' };
    }

    if (!response.ok) {
      const retryAfter = Number(response.headers.get('retry-after') ?? Number.NaN);
      return {
        ok: false,
        kind: 'http',
        httpStatus: response.status,
        message: `HTTP ${response.status}`,
        retryAfterMs: Number.isFinite(retryAfter) && retryAfter >= 0 ? retryAfter * 1000 : undefined,
      };
    }

    const reported = Number(data?.usage?.cost ?? Number.NaN);
    const reportedMicro = Number.isFinite(reported) && reported >= 0 ? Math.ceil(reported * 1_000_000) : undefined;
    const choice = data?.choices?.[0];
    const content = choice?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      return { ok: false, kind: 'bad_response', message: 'Provider returned no content', costMicroUsd: reportedMicro };
    }

    const promptTokens = Number(data.usage?.prompt_tokens);
    const completionTokens = Number(data.usage?.completion_tokens);
    const hasUsage = Number.isFinite(promptTokens) && Number.isFinite(completionTokens);
    return {
      ok: true,
      content,
      truncated: choice.finish_reason === 'length',
      promptTokens: hasUsage ? promptTokens : 0,
      completionTokens: hasUsage ? completionTokens : 0,
      costMicroUsd: reportedMicro ?? (hasUsage ? Math.ceil(promptTokens * spec.inputPrice + completionTokens * spec.outputPrice) : worstCase),
      costSource: reportedMicro !== undefined ? 'provider' : hasUsage ? 'catalog' : 'worst_case',
    };
  }
}
