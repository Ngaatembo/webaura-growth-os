import type { Env } from '../lib/types';

interface ModelConfig {
  id: string;
  provider: string;
  endpoint: string;
  apiKey: string;
}

interface AgentDefinition {
  id: string;
  name: string;
  role: string;
  instructions: string;
  tools: string[];
  inputSchema: Record<string, any>;
  outputSchema: Record<string, any>;
}

interface RunAgentOptions {
  modelId?: string;
  maxTokens?: number;
  temperature?: number;
}

interface AgentResult {
  output: Record<string, any>;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  durationMs: number;
}

export class ModelRouter {
  private env: Env;
  private modelConfigs: Map<string, ModelConfig> = new Map();
  private providerHealth: Map<string, { healthy: boolean; lastCheck: number; errorCount: number }> = new Map();

  constructor(env: Env) {
    this.env = env;
    this.initializeModelConfigs();
  }

  private initializeModelConfigs() {
    // OpenAI models
    if (this.env.OPENAI_API_KEY) {
      this.modelConfigs.set('gpt-4o', {
        id: 'gpt-4o',
        provider: 'openai',
        endpoint: 'https://api.openai.com/v1/chat/completions',
        apiKey: this.env.OPENAI_API_KEY,
      });
      this.modelConfigs.set('gpt-4o-mini', {
        id: 'gpt-4o-mini',
        provider: 'openai',
        endpoint: 'https://api.openai.com/v1/chat/completions',
        apiKey: this.env.OPENAI_API_KEY,
      });
    }

    // Anthropic models
    if (this.env.ANTHROPIC_API_KEY) {
      this.modelConfigs.set('claude-3-5-sonnet', {
        id: 'claude-3-5-sonnet-20241022',
        provider: 'anthropic',
        endpoint: 'https://api.anthropic.com/v1/messages',
        apiKey: this.env.ANTHROPIC_API_KEY,
      });
      this.modelConfigs.set('claude-3-haiku', {
        id: 'claude-3-haiku-20240307',
        provider: 'anthropic',
        endpoint: 'https://api.anthropic.com/v1/messages',
        apiKey: this.env.ANTHROPIC_API_KEY,
      });
    }

    // Google models
    if (this.env.GOOGLE_AI_API_KEY) {
      this.modelConfigs.set('gemini-1.5-pro', {
        id: 'gemini-1.5-pro',
        provider: 'google',
        endpoint: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-pro:generateContent',
        apiKey: this.env.GOOGLE_AI_API_KEY,
      });
    }

    // OpenRouter models (if configured)
    if (this.env.OPENROUTER_API_KEY) {
      this.modelConfigs.set('openrouter', {
        id: 'openrouter',
        provider: 'openrouter',
        endpoint: 'https://openrouter.ai/api/v1/chat/completions',
        apiKey: this.env.OPENROUTER_API_KEY,
      });
    }

    // Groq (OpenAI-compatible endpoint)
    if (this.env.GROQ_API_KEY) {
      this.modelConfigs.set('gpt-oss-120b', {
        id: 'openai/gpt-oss-120b',
        provider: 'openai',
        endpoint: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: this.env.GROQ_API_KEY,
      });
    }
  }

  async runAgent(
    agent: AgentDefinition,
    input: Record<string, any>,
    options: RunAgentOptions = {}
  ): Promise<AgentResult> {
    const startTime = Date.now();
    const modelId = options.modelId || 'gpt-4o-mini';
    const config = this.modelConfigs.get(modelId);

    if (!config) {
      throw new Error(`Model ${modelId} not configured`);
    }

    // Check provider health
    if (!await this.isProviderHealthy(config.provider)) {
      // Try fallback models
      const fallbackModel = this.getFallbackModel(modelId);
      if (fallbackModel) {
        return this.runAgent(agent, input, { ...options, modelId: fallbackModel });
      }
      throw new Error(`Provider ${config.provider} is unhealthy`);
    }

    try {
      let result: AgentResult;

      switch (config.provider) {
        case 'openai':
          result = await this.callOpenAI(config, agent, input, options);
          break;
        case 'anthropic':
          result = await this.callAnthropic(config, agent, input, options);
          break;
        case 'google':
          result = await this.callGoogle(config, agent, input, options);
          break;
        case 'openrouter':
          result = await this.callOpenRouter(config, agent, input, options);
          break;
        default:
          throw new Error(`Unsupported provider: ${config.provider}`);
      }

      result.durationMs = Date.now() - startTime;
      this.recordSuccess(config.provider);
      return result;
    } catch (error) {
      this.recordFailure(config.provider);
      throw error;
    }
  }

  private async callOpenAI(
    config: ModelConfig,
    agent: AgentDefinition,
    input: Record<string, any>,
    options: RunAgentOptions
  ): Promise<AgentResult> {
    const messages = [
      { role: 'system', content: agent.instructions + '\n\nReturn your answer as a JSON object.' },
      { role: 'user', content: JSON.stringify(input) },
    ];

    const response = await fetch(config.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.id,
        messages,
        max_tokens: options.maxTokens || 4000,
        temperature: options.temperature ?? 0.7,
        response_format: { type: 'json_object' },
      }),
    });

    if (!response.ok) {
      const error = await response.json() as { error?: { message?: string } };
      throw new Error(`OpenAI error: ${error.error?.message || response.statusText}`);
    }

    const data = await response.json() as Record<string, any>;
    const content = data.choices[0]?.message?.content;

    return {
      output: JSON.parse(content || '{}'),
      usage: {
        promptTokens: data.usage?.prompt_tokens || 0,
        completionTokens: data.usage?.completion_tokens || 0,
        totalTokens: data.usage?.total_tokens || 0,
      },
      durationMs: 0, // Will be set by caller
    };
  }

  private async callAnthropic(
    config: ModelConfig,
    agent: AgentDefinition,
    input: Record<string, any>,
    options: RunAgentOptions
  ): Promise<AgentResult> {
    const response = await fetch(config.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': config.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: config.id,
        system: agent.instructions,
        messages: [{ role: 'user', content: JSON.stringify(input) }],
        max_tokens: options.maxTokens || 4000,
        temperature: options.temperature ?? 0.7,
      }),
    });

    if (!response.ok) {
      const error = await response.json() as { error?: { message?: string } };
      throw new Error(`Anthropic error: ${error.error?.message || response.statusText}`);
    }

    const data = await response.json() as Record<string, any>;
    const content = data.content[0]?.text;

    return {
      output: JSON.parse(content || '{}'),
      usage: {
        promptTokens: data.usage?.input_tokens || 0,
        completionTokens: data.usage?.output_tokens || 0,
        totalTokens: (data.usage?.input_tokens || 0) + (data.usage?.output_tokens || 0),
      },
      durationMs: 0,
    };
  }

  private async callGoogle(
    config: ModelConfig,
    agent: AgentDefinition,
    input: Record<string, any>,
    options: RunAgentOptions
  ): Promise<AgentResult> {
    const url = `${config.endpoint}?key=${config.apiKey}`;

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        contents: [
          { role: 'user', parts: [{ text: `${agent.instructions}\n\nInput: ${JSON.stringify(input)}` }] },
        ],
        generationConfig: {
          maxOutputTokens: options.maxTokens || 4000,
          temperature: options.temperature ?? 0.7,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!response.ok) {
      const error = await response.json() as { error?: { message?: string } };
      throw new Error(`Google error: ${error.error?.message || response.statusText}`);
    }

    const data = await response.json() as Record<string, any>;
    const content = data.candidates[0]?.content?.parts[0]?.text;

    return {
      output: JSON.parse(content || '{}'),
      usage: {
        promptTokens: data.usageMetadata?.promptTokenCount || 0,
        completionTokens: data.usageMetadata?.candidatesTokenCount || 0,
        totalTokens: data.usageMetadata?.totalTokenCount || 0,
      },
      durationMs: 0,
    };
  }

  private async callOpenRouter(
    config: ModelConfig,
    agent: AgentDefinition,
    input: Record<string, any>,
    options: RunAgentOptions
  ): Promise<AgentResult> {
    // OpenRouter uses OpenAI-compatible format
    const messages = [
      { role: 'system', content: agent.instructions + '\n\nReturn your answer as a JSON object.' },
      { role: 'user', content: JSON.stringify(input) },
    ];

    const response = await fetch(config.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${config.apiKey}`,
        'HTTP-Referer': this.env.APP_URL || 'https://app.webaura.co.zw',
        'X-Title': 'WebAura Growth OS',
      },
      body: JSON.stringify({
        model: options.modelId || 'openai/gpt-4o-mini',
        messages,
        max_tokens: options.maxTokens || 4000,
        temperature: options.temperature ?? 0.7,
        response_format: { type: 'json_object' },
      }),
    });

    if (!response.ok) {
      const error = await response.json() as { error?: { message?: string } };
      throw new Error(`OpenRouter error: ${error.error?.message || response.statusText}`);
    }

    const data = await response.json() as Record<string, any>;
    const content = data.choices[0]?.message?.content;

    return {
      output: JSON.parse(content || '{}'),
      usage: {
        promptTokens: data.usage?.prompt_tokens || 0,
        completionTokens: data.usage?.completion_tokens || 0,
        totalTokens: data.usage?.total_tokens || 0,
      },
      durationMs: 0,
    };
  }

  private async isProviderHealthy(provider: string): Promise<boolean> {
    const health = this.providerHealth.get(provider);
    if (!health) return true; // Unknown provider, assume healthy

    // Check if we've checked recently (within 5 minutes)
    if (Date.now() - health.lastCheck < 5 * 60 * 1000) {
      return health.healthy;
    }

    // Perform health check
    const isHealthy = await this.performHealthCheck(provider);
    this.providerHealth.set(provider, {
      healthy: isHealthy,
      lastCheck: Date.now(),
      errorCount: isHealthy ? 0 : health.errorCount + 1,
    });

    return isHealthy;
  }

  private async performHealthCheck(provider: string): Promise<boolean> {
    try {
      // Simple health check - try a minimal request
      const config = Array.from(this.modelConfigs.values()).find(m => m.provider === provider);
      if (!config) return false;

      const response = await fetch(config.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(config.provider === 'openai' || config.provider === 'openrouter'
            ? { 'Authorization': `Bearer ${config.apiKey}` }
            : config.provider === 'anthropic'
              ? { 'x-api-key': config.apiKey, 'anthropic-version': '2023-06-01' }
              : {}),
        },
        body: JSON.stringify(
          config.provider === 'google'
            ? { contents: [{ role: 'user', parts: [{ text: 'hi' }] }], generationConfig: { maxOutputTokens: 1 } }
            : { model: config.id, messages: [{ role: 'user', content: 'hi' }], max_tokens: 1 }
        ),
        signal: AbortSignal.timeout(5000),
      });

      return response.ok;
    } catch {
      return false;
    }
  }

  private recordSuccess(provider: string) {
    const health = this.providerHealth.get(provider) || { healthy: true, lastCheck: 0, errorCount: 0 };
    health.healthy = true;
    health.errorCount = 0;
    health.lastCheck = Date.now();
    this.providerHealth.set(provider, health);
  }

  private recordFailure(provider: string) {
    const health = this.providerHealth.get(provider) || { healthy: true, lastCheck: 0, errorCount: 0 };
    health.errorCount += 1;
    if (health.errorCount >= 3) {
      health.healthy = false;
    }
    health.lastCheck = Date.now();
    this.providerHealth.set(provider, health);
  }

  private getFallbackModel(failedModelId: string): string | null {
    // Define fallback chains
    const fallbackChains: Record<string, string[]> = {
      'gpt-4o': ['gpt-4o-mini', 'claude-3-haiku'],
      'gpt-4o-mini': ['claude-3-haiku'],
      'claude-3-5-sonnet': ['claude-3-haiku', 'gpt-4o-mini'],
      'claude-3-haiku': ['gpt-4o-mini'],
      'gemini-1.5-pro': ['gpt-4o-mini', 'claude-3-haiku'],
    };

    const fallbacks = fallbackChains[failedModelId] || [];
    for (const fallback of fallbacks) {
      if (this.modelConfigs.has(fallback)) {
        const health = this.providerHealth.get(this.modelConfigs.get(fallback)?.provider || '');
        if (!health || health.healthy) {
          return fallback;
        }
      }
    }

    return null;
  }

  async getProviderStatus(): Promise<Record<string, { healthy: boolean; models: string[] }>> {
    const status: Record<string, { healthy: boolean; models: string[] }> = {};

    for (const [modelId, config] of this.modelConfigs) {
      const provider = config.provider;
      if (!status[provider]) {
        status[provider] = {
          healthy: (await this.isProviderHealthy(provider)),
          models: [],
        };
      }
      status[provider].models.push(modelId);
    }

    return status;
  }
}