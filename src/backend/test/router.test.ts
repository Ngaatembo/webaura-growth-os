import { beforeEach, describe, expect, test } from 'vitest';
import { ModelRouter, currentPeriod, usdToMicro, type CompletionRequest } from '../src/services/model-router';
import { sweep } from '../src/jobs';
import { type Account, GROQ, OPENROUTER, chat, db, env, newOwner, stubFetch } from './helpers';

let owner: Account;
beforeEach(async () => {
  owner = await newOwner();
  await db.batch([db.prepare('DELETE FROM provider_health'), db.prepare('DELETE FROM model_executions'), db.prepare('DELETE FROM budget_periods')]);
});

const request = (extra: Partial<CompletionRequest> = {}): CompletionRequest => ({
  tenantId: owner.tenantId, purpose: 'test', taskType: 'drafting', messages: [{ role: 'user', content: 'hi' }], maxTokens: 100, ...extra,
});
const complete = (extra?: Partial<CompletionRequest>, overrides = {}) => new ModelRouter({ ...env, ...overrides }).complete(request(extra));
const executions = async () => (await db.prepare('SELECT * FROM model_executions ORDER BY created_at, rowid').all<any>()).results;
const budget = (scope: string) => db.prepare('SELECT * FROM budget_periods WHERE scope = ? AND period = ?').bind(scope, currentPeriod()).first<any>();
const fail = (status: number, headers = {}) => new Response('{}', { status, headers });

describe('selection and fallback', () => {
  test('records provider, model, tokens, cost, duration and tenant', async () => {
    stubFetch({ [GROQ]: () => chat('ok') });
    const result = await complete();
    expect(result.model.id).toBe('groq/gpt-oss-120b');
    const [row] = await executions();
    expect(row).toMatchObject({ tenant_id: owner.tenantId, provider: 'groq', model: 'groq/gpt-oss-120b', status: 'succeeded', prompt_tokens: 100, completion_tokens: 50, cost_micro_usd: 73, cost_source: 'catalog' });
    expect(row.duration_ms).toBeGreaterThanOrEqual(0);
    expect(await budget('system')).toMatchObject({ spent_micro_usd: 73, reserved_micro_usd: 0 });
    expect(await budget(`tenant:${owner.tenantId}`)).toMatchObject({ spent_micro_usd: 73, reserved_micro_usd: 0 });
  });

  test('never calls a provider without a key', async () => {
    const calls = stubFetch({ [OPENROUTER]: () => chat('ok', { prompt_tokens: 1, completion_tokens: 1, cost: 0.00002 }) });
    const result = await complete({}, { GROQ_API_KEY: '' });
    expect(result.model.provider).toBe('openrouter');
    expect(result.costMicroUsd).toBe(20);
    expect(calls).toHaveLength(1);
    expect(calls[0].body.provider).toEqual({ max_price: { prompt: 0.6, completion: 0.9 }, require_parameters: true });
    await expect(complete({}, { GROQ_API_KEY: '', OPENROUTER_API_KEY: '' })).rejects.toMatchObject({ code: 'MODEL_UNAVAILABLE' });
  });

  test('retries a 429 once, then falls back', async () => {
    const calls = stubFetch({ [GROQ]: () => fail(429, { 'retry-after': '0' }), [OPENROUTER]: () => chat('ok') });
    expect((await complete()).model.provider).toBe('openrouter');
    expect(calls.map((c) => c.host)).toEqual([GROQ, GROQ, OPENROUTER]);
  });

  test('does not wait for a long Retry-After', async () => {
    const calls = stubFetch({ [GROQ]: () => fail(429, { 'retry-after': '600' }), [OPENROUTER]: () => chat('ok') });
    await complete();
    expect(calls.map((c) => c.host)).toEqual([GROQ, OPENROUTER]);
  });

  test('a rejected key takes the provider out of rotation at once', async () => {
    const calls = stubFetch({ [GROQ]: () => fail(401), [OPENROUTER]: () => chat('ok') });
    await complete();
    await complete();
    expect(calls.map((c) => c.host)).toEqual([GROQ, OPENROUTER, OPENROUTER]);
    const status = await new ModelRouter(env).providerStatus();
    expect(status.find((row) => row.provider === 'groq')).toMatchObject({ configured: true, available: false });
  });

  test('a provider returns to rotation after its pause and one success clears it', async () => {
    stubFetch({ [GROQ]: () => chat('ok') });
    await db.prepare("INSERT INTO provider_health VALUES ('groq', 5, '2020-01-01T00:00:00.000Z', 'x', '2020')").run();
    expect((await complete()).model.provider).toBe('groq');
    expect(await db.prepare('SELECT consecutive_failures FROM provider_health').first('consecutive_failures')).toBe(0);
  });

  test('a bad request does not count against provider health', async () => {
    stubFetch({ [GROQ]: () => fail(400), [OPENROUTER]: () => fail(400) });
    await expect(complete()).rejects.toMatchObject({ code: 'MODEL_UNAVAILABLE' });
    expect((await db.prepare('SELECT * FROM provider_health').all()).results).toEqual([]);
  });

  test('a chosen model is never silently swapped', async () => {
    const calls = stubFetch({ [GROQ]: () => fail(500), [OPENROUTER]: () => chat('ok') });
    await expect(complete({ modelId: 'groq/gpt-oss-120b' })).rejects.toMatchObject({ code: 'MODEL_UNAVAILABLE' });
    expect(calls.every((c) => c.host === GROQ)).toBe(true);
    await expect(complete({ modelId: 'gpt-4o' })).rejects.toThrow('not available');
  });

  test('an excluded family is never used', async () => {
    const calls = stubFetch({ [OPENROUTER]: () => chat('ok') });
    expect((await complete({ taskType: 'review', excludeFamilies: ['gpt-oss'] })).model.family).toBe('llama');
    await expect(complete({ taskType: 'review', excludeFamilies: ['gpt-oss', 'llama'] })).rejects.toMatchObject({ code: 'MODEL_UNAVAILABLE' });
    expect(calls).toHaveLength(1);
  });

  test('a timeout is charged at the worst case and falls back', async () => {
    const hang = (_u: string, _b: any, init: RequestInit) => new Promise<Response>((_, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)));
    stubFetch({ [GROQ]: hang, [OPENROUTER]: () => chat('ok') });
    expect((await complete({ timeoutMs: 30 })).model.provider).toBe('openrouter');
    const [first] = await executions();
    expect(first).toMatchObject({ status: 'timeout', cost_source: 'worst_case' });
    expect(first.cost_micro_usd).toBe(first.reserved_micro_usd);
  });
});

describe('budgets', () => {
  test('missing or malformed limits mean zero, not unlimited', async () => {
    for (const value of [undefined, '', 'abc', '-5', 'Infinity', 'NaN']) expect(usdToMicro(value)).toBe(0);
    expect(usdToMicro('0.5')).toBe(500_000);
    const calls = stubFetch({});
    await expect(complete({}, { SYSTEM_MONTHLY_AI_BUDGET_USD: undefined })).rejects.toMatchObject({ code: 'BUDGET_EXCEEDED' });
    await expect(complete({}, { DEFAULT_TENANT_MONTHLY_AI_BUDGET_USD: 'five' })).rejects.toMatchObject({ code: 'BUDGET_EXCEEDED' });
    expect(calls).toHaveLength(0);
  });

  test('parallel calls cannot overshoot the limit together', async () => {
    // One call to this model reserves about 266 micro-USD, so at most three fit in 1000.
    let started = 0;
    stubFetch({ [GROQ]: async () => { started++; await new Promise((r) => setTimeout(r, 50)); return chat('ok'); } });
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => complete({ modelId: 'groq/gpt-oss-120b' }, { DEFAULT_TENANT_MONTHLY_AI_BUDGET_USD: '0.001' })));
    expect(results.filter((r) => r.status === 'fulfilled').length).toBe(started);
    expect(started).toBeGreaterThan(0);
    expect(started).toBeLessThanOrEqual(3);
    const row = await budget(`tenant:${owner.tenantId}`);
    expect(row.reserved_micro_usd).toBe(0);
    expect(row.spent_micro_usd).toBeLessThanOrEqual(1000);
  });

  test('one tenant running out does not affect another', async () => {
    stubFetch({ [GROQ]: () => chat('ok') });
    const other = await newOwner();
    await db.prepare('UPDATE tenants SET ai_monthly_budget_micro_usd = 0 WHERE id = ?').bind(owner.tenantId).run();
    await expect(complete()).rejects.toMatchObject({ code: 'BUDGET_EXCEEDED' });
    await expect(complete({ tenantId: other.tenantId })).resolves.toBeTruthy();
  });

  test('a per-run cap includes retries and fallbacks', async () => {
    const calls = stubFetch({ [GROQ]: () => { throw new TypeError('network'); }, [OPENROUTER]: () => chat('ok') });
    await expect(complete({ maxCostMicroUsd: 300 })).rejects.toMatchObject({ code: 'BUDGET_EXCEEDED' });
    expect(calls).toHaveLength(1);
  });

  test('a call that never reported back is charged by the sweeper', async () => {
    stubFetch({ [GROQ]: () => chat('ok') });
    await complete();
    await db.prepare("INSERT INTO model_executions (id, tenant_id, purpose, task_type, provider, model, period, reserved_micro_usd, created_at) VALUES ('lost', ?, 'x', 'x', 'groq', 'm', ?, 500, '2020-01-01T00:00:00.000Z')").bind(owner.tenantId, currentPeriod()).run();
    await sweep(env);
    expect(await budget('system')).toMatchObject({ spent_micro_usd: 573, reserved_micro_usd: 0 });
    await expect(db.prepare("UPDATE model_executions SET cost_micro_usd = 0 WHERE id = 'lost'").run()).rejects.toThrow('EXECUTION_ALREADY_SETTLED');
  });
});
