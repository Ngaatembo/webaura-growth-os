import type { Env } from '../lib/types';

interface ModelConfig {
  id: string;
  provider: 'openai' | 'anthropic' | 'google' | 'openrouter' | 'groq';
  endpoint: string;
  apiKey: string;
}

interface AgentDefinition {
  id: string; name: string; role: string; instructions: string;
  tools: string[]; inputSchema: Record<string, any>; outputSchema: Record<string, any>;
}

interface RunAgentOptions { modelId?: string; maxTokens?: number; temperature?: number }
interface AgentResult {
  output: Record<string, any>;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
  durationMs: number;
  modelId: string;
  provider: string;
}

export class ModelRouter {
  private env: Env;
  private modelConfigs = new Map<string, ModelConfig>();
  private providerHealth = new Map<string, { healthy: boolean; lastCheck: number; errorCount: number }>();

  constructor(env: Env) { this.env = env; this.initializeModelConfigs(); }

  private initializeModelConfigs() {
    const add = (key: string, config: ModelConfig) => this.modelConfigs.set(key, config);
    if (this.env.GOOGLE_AI_API_KEY) {
      const model = this.env.GOOGLE_AI_MODEL || 'gemini-3.8-flash';
      add('gemini-free', { id: model, provider: 'google',
        endpoint: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        apiKey: this.env.GOOGLE_AI_API_KEY });
      add(model, { id: model, provider: 'google',
        endpoint: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        apiKey: this.env.GOOGLE_AI_API_KEY });
    }
    if (this.env.GROQ_API_KEY) {
      const model = this.env.GROQ_MODEL || 'openai/gpt-oss-20b';
      add('groq-free', { id: model, provider: 'groq', endpoint: 'https://api.groq.com/openai/v1/chat/completions', apiKey: this.env.GROQ_API_KEY });
      add(model, { id: model, provider: 'groq', endpoint: 'https://api.groq.com/openai/v1/chat/completions', apiKey: this.env.GROQ_API_KEY });
    }
    if (this.env.OPENROUTER_API_KEY) {
      const model = this.env.OPENROUTER_FREE_MODEL || 'openrouter/free';
      add('openrouter-free', { id: model, provider: 'openrouter', endpoint: 'https://openrouter.ai/api/v1/chat/completions', apiKey: this.env.OPENROUTER_API_KEY });
      add(model, { id: model, provider: 'openrouter', endpoint: 'https://openrouter.ai/api/v1/chat/completions', apiKey: this.env.OPENROUTER_API_KEY });
    }
    if (this.env.OPENAI_API_KEY) {
      for (const model of ['gpt-4o-mini', 'gpt-4o']) add(model, { id: model, provider: 'openai', endpoint: 'https://api.openai.com/v1/chat/completions', apiKey: this.env.OPENAI_API_KEY });
    }
    if (this.env.ANTHROPIC_API_KEY) {
      add('claude-3-5-sonnet', { id: 'claude-3-5-sonnet-20241022', provider: 'anthropic', endpoint: 'https://api.anthropic.com/v1/messages', apiKey: this.env.ANTHROPIC_API_KEY });
      add('claude-3-haiku', { id: 'claude-3-haiku-20240307', provider: 'anthropic', endpoint: 'https://api.anthropic.com/v1/messages', apiKey: this.env.ANTHROPIC_API_KEY });
    }
  }

  getAvailableModels() {
    return Array.from(this.modelConfigs.entries()).map(([key, value]) => ({
      id: key, provider: value.provider, model: value.id,
      freeTierCandidate: ['google', 'openrouter'].includes(value.provider),
    }));
  }

  async runAgent(agent: AgentDefinition, input: Record<string, any>, options: RunAgentOptions = {}): Promise<AgentResult> {
    const requested = options.modelId || this.env.DEFAULT_AI_MODEL;
    if (requested && !this.modelConfigs.has(requested)) {
      throw new Error(`Requested model "${requested}" is not configured. Configure its provider key/model or choose an available model.`);
    }
    const freeFirst = ['gemini-free', 'openrouter-free'];
    // Groq's current model catalogue is metered; only use it when the operator opts in.
    const meteredFallback = this.env.ALLOW_METERED_GROQ === 'true' ? ['groq-free'] : [];
    const paidFallback = ['gpt-4o-mini', 'claude-3-haiku', 'gpt-4o', 'claude-3-5-sonnet'];
    const candidates = requested
      ? [requested, ...freeFirst, ...meteredFallback, ...paidFallback]
      : [...freeFirst, ...meteredFallback, ...paidFallback];
    const ordered = [...new Set(candidates)].filter(id => this.modelConfigs.has(id));
    if (!ordered.length) throw new Error('No AI provider configured. Add GOOGLE_AI_API_KEY or OPENROUTER_API_KEY for free-tier routing; Groq is metered and requires ALLOW_METERED_GROQ=true.');

    const errors: string[] = [];
    const attemptedProviders = new Set<string>();
    for (const modelKey of ordered) {
      const config = this.modelConfigs.get(modelKey)!;
      if (attemptedProviders.has(config.provider)) continue;
      attemptedProviders.add(config.provider);
      if (!this.isProviderAvailable(config.provider)) {
        errors.push(`${modelKey}: provider circuit is open`);
        continue;
      }
      const started = Date.now();
      try {
        const result = await this.callModel(config, agent, input, options);
        this.recordSuccess(config.provider);
        return { ...result, modelId: modelKey, provider: config.provider, durationMs: Date.now() - started };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown provider error';
        errors.push(`${modelKey}: ${message}`);
        this.recordFailure(config.provider);
      }
    }
    throw new Error(`All configured AI providers failed. ${errors.join(' | ')}`);
  }

  private async callModel(config: ModelConfig, agent: AgentDefinition, input: Record<string, any>, options: RunAgentOptions): Promise<AgentResult> {
    if (config.provider === 'google') return this.callGoogle(config, agent, input, options);
    if (config.provider === 'anthropic') return this.callAnthropic(config, agent, input, options);
    return this.callOpenAICompatible(config, agent, input, options);
  }

  private async callOpenAICompatible(config: ModelConfig, agent: AgentDefinition, input: Record<string, any>, options: RunAgentOptions): Promise<AgentResult> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` };
    if (config.provider === 'openrouter') {
      headers['HTTP-Referer'] = this.env.APP_URL || 'https://app.webaura.co.zw';
      headers['X-Title'] = 'WebAura Growth OS';
    }
    const response = await fetch(config.endpoint, {
      method: 'POST', headers,
      body: JSON.stringify({
        model: config.id,
        messages: [{ role: 'system', content: agent.instructions }, { role: 'user', content: JSON.stringify(input) }],
        max_tokens: Math.min(options.maxTokens || 1800, 4000),
        temperature: options.temperature ?? 0.4,
        response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(30000),
    });
    const data = await response.json() as any;
    if (!response.ok) throw new Error(data?.error?.message || `${config.provider} HTTP ${response.status}`);
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') throw new Error(`${config.provider} returned no text content`);
    return { output: this.parseJson(content), usage: {
      promptTokens: data.usage?.prompt_tokens || 0,
      completionTokens: data.usage?.completion_tokens || 0,
      totalTokens: data.usage?.total_tokens || 0,
    }, durationMs: 0, modelId: config.id, provider: config.provider };
  }

  private async callGoogle(config: ModelConfig, agent: AgentDefinition, input: Record<string, any>, options: RunAgentOptions): Promise<AgentResult> {
    const response = await fetch(`${config.endpoint}?key=${encodeURIComponent(config.apiKey)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: agent.instructions }] },
        contents: [{ role: 'user', parts: [{ text: JSON.stringify(input) }] }],
        generationConfig: { maxOutputTokens: Math.min(options.maxTokens || 1800, 4000), temperature: options.temperature ?? 0.4, responseMimeType: 'application/json' },
      }),
      signal: AbortSignal.timeout(30000),
    });
    const data = await response.json() as any;
    if (!response.ok) throw new Error(data?.error?.message || `Google HTTP ${response.status}`);
    const content = data?.candidates?.[0]?.content?.parts?.map((part: any) => part.text || '').join('');
    if (!content) throw new Error('Google returned no text content');
    return { output: this.parseJson(content), usage: {
      promptTokens: data.usageMetadata?.promptTokenCount || 0,
      completionTokens: data.usageMetadata?.candidatesTokenCount || 0,
      totalTokens: data.usageMetadata?.totalTokenCount || 0,
    }, durationMs: 0, modelId: config.id, provider: 'google' };
  }

  private async callAnthropic(config: ModelConfig, agent: AgentDefinition, input: Record<string, any>, options: RunAgentOptions): Promise<AgentResult> {
    const response = await fetch(config.endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': config.apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: config.id, system: `${agent.instructions}\nReturn valid JSON only.`, messages: [{ role: 'user', content: JSON.stringify(input) }], max_tokens: Math.min(options.maxTokens || 1800, 4000), temperature: options.temperature ?? 0.4 }),
      signal: AbortSignal.timeout(30000),
    });
    const data = await response.json() as any;
    if (!response.ok) throw new Error(data?.error?.message || `Anthropic HTTP ${response.status}`);
    const content = data?.content?.map((part: any) => part.text || '').join('');
    if (!content) throw new Error('Anthropic returned no text content');
    return { output: this.parseJson(content), usage: {
      promptTokens: data.usage?.input_tokens || 0, completionTokens: data.usage?.output_tokens || 0,
      totalTokens: (data.usage?.input_tokens || 0) + (data.usage?.output_tokens || 0),
    }, durationMs: 0, modelId: config.id, provider: 'anthropic' };
  }

  private parseJson(content: string): Record<string, any> {
    const cleaned = content.trim().replace(/^\`\`\`(?:json)?\s*/i, '').replace(/\s*\`\`\`$/, '');
    const parsed = JSON.parse(cleaned);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Model output must be a JSON object');
    return parsed;
  }

  private isProviderAvailable(provider: string): boolean {
    const health = this.providerHealth.get(provider);
    return !health || health.healthy || Date.now() - health.lastCheck > 60_000;
  }
  private recordSuccess(provider: string) {
    this.providerHealth.set(provider, { healthy: true, lastCheck: Date.now(), errorCount: 0 });
  }
  private recordFailure(provider: string) {
    const previous = this.providerHealth.get(provider) || { healthy: true, lastCheck: 0, errorCount: 0 };
    const errorCount = previous.errorCount + 1;
    this.providerHealth.set(provider, { healthy: errorCount < 3, lastCheck: Date.now(), errorCount });
  }
  async getProviderStatus(): Promise<Record<string, { healthy: boolean; models: string[] }>> {
    const status: Record<string, { healthy: boolean; models: string[] }> = {};
    for (const [modelId, config] of this.modelConfigs) {
      if (!status[config.provider]) status[config.provider] = { healthy: this.isProviderAvailable(config.provider), models: [] };
      status[config.provider].models.push(modelId);
    }
    return status;
  }
}
