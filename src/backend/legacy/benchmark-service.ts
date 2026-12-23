import type { Env } from '../lib/types';
import { ModelRouter } from './model-router';
import { getSupabaseClient } from '../lib/supabase';

export interface BenchmarkTask {
  id: string;
  name: string;
  category: string;
  description: string;
  input: Record<string, any>;
  expectedOutput?: Record<string, any>;
  evaluationCriteria: EvaluationCriterion[];
  timeoutMs: number;
}

export interface EvaluationCriterion {
  name: string;
  type: 'exact_match' | 'contains' | 'schema_valid' | 'quality_score' | 'custom';
  weight: number;
  expectedValue?: any;
  customEvaluator?: string; // Function name for custom evaluation
}

export interface BenchmarkResult {
  taskId: string;
  modelId: string;
  provider: string;
  success: boolean;
  output?: Record<string, any>;
  latencyMs: number;
  tokensUsed: { prompt: number; completion: number; total: number };
  cost: number;
  scores: Record<string, number>;
  overallScore: number;
  error?: string;
  timestamp: string;
}

export interface BenchmarkRun {
  id: string;
  name: string;
  tasks: BenchmarkTask[];
  models: string[];
  status: 'pending' | 'running' | 'completed' | 'failed';
  results: BenchmarkResult[];
  startedAt: string;
  completedAt?: string;
  summary?: BenchmarkSummary;
}

export interface BenchmarkSummary {
  totalTasks: number;
  totalModels: number;
  completedRuns: number;
  failedRuns: number;
  bestModelByCategory: Record<string, { modelId: string; score: number }>;
  costComparison: Record<string, number>;
  latencyComparison: Record<string, number>;
  recommendations: string[];
}

export class BenchmarkService {
  private env: Env;
  private modelRouter: ModelRouter;
  private tasks: Map<string, BenchmarkTask> = new Map();
  private runs: Map<string, BenchmarkRun> = new Map();

  constructor(env: Env) {
    this.env = env;
    this.modelRouter = new ModelRouter(env);
    this.registerBuiltinTasks();
  }

  private registerBuiltinTasks() {
    // Prospect Research Task
    this.registerTask({
      id: 'prospect-research',
      name: 'Prospect Research',
      category: 'research',
      description: 'Research a company and identify key decision makers, pain points, and buying signals',
      input: {
        companyName: 'Acme Corporation',
        website: 'https://acme-corp.example.com',
        industry: 'B2B SaaS',
      },
      evaluationCriteria: [
        { name: 'identifies_decision_makers', type: 'schema_valid', weight: 0.3 },
        { name: 'finds_pain_points', type: 'contains', weight: 0.3, expectedValue: 'pain' },
        { name: 'buying_signals', type: 'contains', weight: 0.2, expectedValue: 'signal' },
        { name: 'outreach_angle', type: 'schema_valid', weight: 0.2 },
      ],
      timeoutMs: 60000,
    });

    // Business Classification Task
    this.registerTask({
      id: 'business-classification',
      name: 'Business Classification',
      category: 'classification',
      description: 'Classify a business by industry, size, and target market',
      input: {
        businessDescription: 'We help small businesses automate their accounting and tax filing using AI.',
        website: 'https://taxauto.example.com',
      },
      evaluationCriteria: [
        { name: 'industry_classification', type: 'exact_match', weight: 0.4, expectedValue: 'FinTech' },
        { name: 'target_market', type: 'contains', weight: 0.3, expectedValue: 'small business' },
        { name: 'business_model', type: 'contains', weight: 0.3, expectedValue: 'SaaS' },
      ],
      timeoutMs: 30000,
    });

    // Lead Scoring Task
    this.registerTask({
      id: 'lead-scoring',
      name: 'Lead Scoring',
      category: 'classification',
      description: 'Score a lead based on BANT criteria and company fit',
      input: {
        prospect: {
          name: 'John Smith',
          company: 'TechStart Inc',
          role: 'CTO',
          companySize: 50,
          industry: 'SaaS',
          website: 'https://techstart.example.com',
          engagement: ['visited pricing page', 'downloaded whitepaper', 'attended webinar'],
        },
      },
      evaluationCriteria: [
        { name: 'score_range', type: 'custom', weight: 0.4, customEvaluator: 'validate_score_range' },
        { name: 'reasoning_quality', type: 'quality_score', weight: 0.3 },
        { name: 'bant_analysis', type: 'schema_valid', weight: 0.3 },
      ],
      timeoutMs: 30000,
    });

    // Sales Message Writing Task
    this.registerTask({
      id: 'sales-message',
      name: 'Sales Message Writing',
      category: 'content_generation',
      description: 'Write a personalized cold email to a prospect',
      input: {
        prospect: {
          name: 'Sarah Johnson',
          company: 'GreenEnergy Solutions',
          role: 'VP Operations',
          painPoints: ['high energy costs', 'regulatory compliance', 'sustainability reporting'],
        },
        sender: {
          name: 'Alex from WebAura',
          company: 'WebAura',
          valueProp: 'We help energy companies reduce costs by 20% through AI optimization',
        },
      },
      evaluationCriteria: [
        { name: 'personalization', type: 'contains', weight: 0.3, expectedValue: 'Sarah' },
        { name: 'mentions_pain_point', type: 'contains', weight: 0.25, expectedValue: 'energy' },
        { name: 'clear_cta', type: 'contains', weight: 0.2, expectedValue: 'call' },
        { name: 'professional_tone', type: 'quality_score', weight: 0.15 },
        { name: 'length_appropriate', type: 'custom', weight: 0.1, customEvaluator: 'validate_email_length' },
      ],
      timeoutMs: 30000,
    });

    // Ad Copy Generation Task
    this.registerTask({
      id: 'ad-copy',
      name: 'Ad Copy Generation',
      category: 'content_generation',
      description: 'Generate Facebook/Instagram ad copy variations',
      input: {
        product: 'AI-powered accounting software for small businesses',
        targetAudience: 'Small business owners, accountants, bookkeepers',
        valueProps: ['Save 10 hours/week', 'Reduce errors by 95%', 'Automatic tax compliance'],
        platform: 'facebook',
      },
      evaluationCriteria: [
        { name: 'has_hook', type: 'contains', weight: 0.25, expectedValue: 'hook' },
        { name: 'mentions_value_props', type: 'contains', weight: 0.25, expectedValue: 'hour' },
        { name: 'has_cta', type: 'contains', weight: 0.2, expectedValue: 'try' },
        { name: 'platform_appropriate', type: 'quality_score', weight: 0.15 },
        { name: 'variations_count', type: 'custom', weight: 0.15, customEvaluator: 'validate_variations' },
      ],
      timeoutMs: 30000,
    });

    // Content Planning Task
    this.registerTask({
      id: 'content-planning',
      name: 'Content Planning',
      category: 'strategy',
      description: 'Create a weekly content calendar for multiple platforms',
      input: {
        businessProfile: {
          name: 'WebAura',
          industry: 'Digital Marketing Agency',
          targetAudience: 'SMB owners, marketing managers',
          platforms: ['linkedin', 'twitter', 'blog'],
        },
        goals: ['brand awareness', 'lead generation', 'thought leadership'],
      },
      evaluationCriteria: [
        { name: 'calendar_structure', type: 'schema_valid', weight: 0.3 },
        { name: 'platform_optimization', type: 'quality_score', weight: 0.25 },
        { name: 'goal_alignment', type: 'quality_score', weight: 0.25 },
        { name: 'variety_formats', type: 'custom', weight: 0.2, customEvaluator: 'validate_format_variety' },
      ],
      timeoutMs: 60000,
    });

    // Image Prompt Generation Task
    this.registerTask({
      id: 'image-prompt',
      name: 'Image Prompt Generation',
      category: 'content_generation',
      description: 'Generate detailed prompts for AI image generation',
      input: {
        concept: 'Modern office workspace with diverse team collaborating on digital strategy',
        brandColors: ['#2563eb', '#1e3a8a', '#ffffff'],
        style: 'professional, clean, contemporary',
        platform: 'linkedin',
      },
      evaluationCriteria: [
        { name: 'descriptive_detail', type: 'quality_score', weight: 0.4 },
        { name: 'brand_alignment', type: 'contains', weight: 0.2, expectedValue: '2563eb' },
        { name: 'platform_appropriate', type: 'quality_score', weight: 0.2 },
        { name: 'technical_specs', type: 'schema_valid', weight: 0.2 },
      ],
      timeoutMs: 30000,
    });

    // Website Audit Summary Task
    this.registerTask({
      id: 'website-audit',
      name: 'Website Audit Summary',
      category: 'analysis',
      description: 'Summarize website audit findings into actionable insights',
      input: {
        auditData: {
          technicalScore: 72,
          issues: [
            { severity: 'high', category: 'performance', description: 'LCP 4.2s exceeds 2.5s threshold' },
            { severity: 'medium', category: 'seo', description: 'Missing meta descriptions on 15 pages' },
            { severity: 'low', category: 'accessibility', description: 'Insufficient color contrast on buttons' },
          ],
          coreWebVitals: { lcp: 4.2, fid: 120, cls: 0.15 },
        },
      },
      evaluationCriteria: [
        { name: 'prioritizes_correctly', type: 'quality_score', weight: 0.4 },
        { name: 'actionable_recommendations', type: 'quality_score', weight: 0.3 },
        { name: 'executive_summary', type: 'contains', weight: 0.15, expectedValue: 'summary' },
        { name: 'effort_impact_matrix', type: 'schema_valid', weight: 0.15 },
      ],
      timeoutMs: 45000,
    });

    // Structured Data Extraction Task
    this.registerTask({
      id: 'data-extraction',
      name: 'Structured Data Extraction',
      category: 'extraction',
      description: 'Extract structured information from unstructured text',
      input: {
        text: 'Acme Corp announced Q3 revenue of $12.5M, up 23% YoY. CEO Jane Smith said "AI products drove 40% of growth." The company hired 50 new employees, bringing total headcount to 320. They plan to expand to Europe in Q1 2025.',
      },
      evaluationCriteria: [
        { name: 'revenue_extracted', type: 'exact_match', weight: 0.25, expectedValue: '12.5M' },
        { name: 'growth_rate', type: 'exact_match', weight: 0.2, expectedValue: '23%' },
        { name: 'key_quote', type: 'contains', weight: 0.2, expectedValue: 'AI products' },
        { name: 'headcount', type: 'exact_match', weight: 0.15, expectedValue: '320' },
        { name: 'expansion_plan', type: 'contains', weight: 0.2, expectedValue: 'Europe' },
      ],
      timeoutMs: 20000,
    });
  }

  registerTask(task: BenchmarkTask) {
    this.tasks.set(task.id, task);
  }

  getTask(id: string): BenchmarkTask | undefined {
    return this.tasks.get(id);
  }

  getAllTasks(): BenchmarkTask[] {
    return Array.from(this.tasks.values());
  }

  getTasksByCategory(category: string): BenchmarkTask[] {
    return Array.from(this.tasks.values()).filter(t => t.category === category);
  }

  async runBenchmark(
    runId: string,
    name: string,
    taskIds: string[],
    modelIds: string[]
  ): Promise<BenchmarkRun> {
    const tasks = taskIds.map(id => this.getTask(id)).filter(Boolean) as BenchmarkTask[];
    const run: BenchmarkRun = {
      id: runId,
      name,
      tasks,
      models: modelIds,
      status: 'running',
      results: [],
      startedAt: new Date().toISOString(),
    };

    this.runs.set(runId, run);

    // Run benchmarks asynchronously
    this.executeBenchmarkRun(runId).catch(err => {
      console.error(`Benchmark run ${runId} failed:`, err);
      run.status = 'failed';
    });

    return run;
  }

  private async executeBenchmarkRun(runId: string): Promise<void> {
    const run = this.runs.get(runId);
    if (!run) return;

    const totalRuns = run.tasks.length * run.models.length;
    let completedRuns = 0;

    for (const task of run.tasks) {
      for (const modelId of run.models) {
        try {
          const result = await this.runSingleBenchmark(task, modelId);
          run.results.push(result);
        } catch (error) {
          run.results.push({
            taskId: task.id,
            modelId,
            provider: 'unknown',
            success: false,
            latencyMs: 0,
            tokensUsed: { prompt: 0, completion: 0, total: 0 },
            cost: 0,
            scores: {},
            overallScore: 0,
            error: error instanceof Error ? error.message : 'Unknown error',
            timestamp: new Date().toISOString(),
          });
        }
        completedRuns++;
      }
    }

    run.status = 'completed';
    run.completedAt = new Date().toISOString();
    run.summary = this.generateSummary(run);

    // Save to database
    await this.saveBenchmarkRun(run);
  }

  private async runSingleBenchmark(task: BenchmarkTask, modelId: string): Promise<BenchmarkResult> {
    const startTime = Date.now();

    // Create a mock agent definition for the task
    const agentDef = {
      id: `benchmark-${task.id}`,
      name: `Benchmark: ${task.name}`,
      role: 'Benchmark Agent',
      instructions: `Complete the following task: ${task.description}. Return results in JSON format.`,
      tools: [],
      inputSchema: { type: 'object', properties: {} },
      outputSchema: { type: 'object', properties: {} },
    };

    try {
      const result = await this.modelRouter.runAgent(agentDef, task.input, {
        modelId,
        maxTokens: 4000,
      });

      const latencyMs = Date.now() - startTime;

      // Evaluate output against criteria
      const scores = this.evaluateOutput(task, result.output);
      const overallScore = this.calculateOverallScore(task, scores);

      return {
        taskId: task.id,
        modelId,
        provider: this.getProviderForModel(modelId),
        success: true,
        output: result.output,
        latencyMs,
        tokensUsed: {
          prompt: result.usage.promptTokens,
          completion: result.usage.completionTokens,
          total: result.usage.totalTokens,
        },
        cost: 0,
        scores,
        overallScore,
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      return {
        taskId: task.id,
        modelId,
        provider: this.getProviderForModel(modelId),
        success: false,
        latencyMs: Date.now() - startTime,
        tokensUsed: { prompt: 0, completion: 0, total: 0 },
        cost: 0,
        scores: {},
        overallScore: 0,
        error: error instanceof Error ? error.message : 'Unknown error',
        timestamp: new Date().toISOString(),
      };
    }
  }

  private evaluateOutput(task: BenchmarkTask, output?: Record<string, any>): Record<string, number> {
    const scores: Record<string, number> = {};

    if (!output) {
      task.evaluationCriteria.forEach(c => { scores[c.name] = 0; });
      return scores;
    }

    const outputStr = JSON.stringify(output).toLowerCase();

    for (const criterion of task.evaluationCriteria) {
      let score = 0;

      switch (criterion.type) {
        case 'exact_match':
          score = outputStr.includes(criterion.expectedValue?.toLowerCase() || '') ? 1 : 0;
          break;
        case 'contains':
          score = outputStr.includes(criterion.expectedValue?.toLowerCase() || '') ? 1 : 0;
          break;
        case 'schema_valid':
          score = this.validateSchema(output, criterion.expectedValue) ? 1 : 0;
          break;
        case 'quality_score':
          score = this.assessQuality(output, criterion.name);
          break;
        case 'custom':
          score = this.runCustomEvaluator(criterion.customEvaluator, output);
          break;
      }

      scores[criterion.name] = score * criterion.weight;
    }

    return scores;
  }

  private validateSchema(output: any, expectedSchema?: any): boolean {
    // Simple schema validation - check if output has expected structure
    if (!expectedSchema) return true;
    try {
      // In production, use a proper JSON schema validator like AJV
      return typeof output === 'object' && output !== null;
    } catch {
      return false;
    }
  }

  private assessQuality(output: any, criterionName: string): number {
    // Simple quality heuristics
    const outputStr = JSON.stringify(output);
    const length = outputStr.length;

    if (length < 100) return 0.3;
    if (length < 500) return 0.6;
    if (length < 2000) return 0.8;
    return 1.0;
  }

  private runCustomEvaluator(evaluatorName?: string, output?: any): number {
    if (!evaluatorName || !output) return 0;

    switch (evaluatorName) {
      case 'validate_score_range':
        const score = output.score || output.qualificationScore;
        return (typeof score === 'number' && score >= 0 && score <= 100) ? 1 : 0;
      case 'validate_email_length':
        const body = output.body || output.message || '';
        const wordCount = body.split(/\s+/).length;
        return (wordCount >= 50 && wordCount <= 200) ? 1 : 0.5;
      case 'validate_variations':
        const variations = output.variations || output.ads || [];
        return (Array.isArray(variations) && variations.length >= 3) ? 1 : 0.5;
      case 'validate_format_variety':
        const items = output.contentCalendar || output.items || [];
        const formats = new Set(items.map((i: any) => i.format || i.type));
        return (formats.size >= 3) ? 1 : 0.5;
      default:
        return 0;
    }
  }

  private calculateOverallScore(task: BenchmarkTask, scores: Record<string, number>): number {
    let totalWeight = 0;
    let weightedSum = 0;

    for (const criterion of task.evaluationCriteria) {
      totalWeight += criterion.weight;
      weightedSum += scores[criterion.name] || 0;
    }

    return totalWeight > 0 ? weightedSum / totalWeight : 0;
  }

  private getProviderForModel(modelId: string): string {
    const providers: Record<string, string> = {
      'gpt-4o': 'openai',
      'gpt-4o-mini': 'openai',
      'claude-3-5-sonnet': 'anthropic',
      'claude-3-haiku': 'anthropic',
      'gemini-1.5-pro': 'google',
      'gemini-1.5-flash': 'google',
    };
    return providers[modelId] || 'unknown';
  }

  private generateSummary(run: BenchmarkRun): BenchmarkSummary {
    const successfulResults = run.results.filter(r => r.success);
    const failedResults = run.results.filter(r => !r.success);

    // Best model by category
    const bestModelByCategory: Record<string, { modelId: string; score: number }> = {};
    const categories = [...new Set(run.tasks.map(t => t.category))];

    for (const category of categories) {
      const categoryResults = successfulResults.filter(r =>
        run.tasks.find(t => t.id === r.taskId)?.category === category
      );

      const modelScores: Record<string, { sum: number; count: number }> = {};
      for (const result of categoryResults) {
        if (!modelScores[result.modelId]) {
          modelScores[result.modelId] = { sum: 0, count: 0 };
        }
        modelScores[result.modelId].sum += result.overallScore;
        modelScores[result.modelId].count++;
      }

      let bestScore = 0;
      let bestModel = '';
      for (const [modelId, stats] of Object.entries(modelScores)) {
        const avg = stats.sum / stats.count;
        if (avg > bestScore) {
          bestScore = avg;
          bestModel = modelId;
        }
      }

      if (bestModel) {
        bestModelByCategory[category] = { modelId: bestModel, score: bestScore };
      }
    }

    // Cost comparison
    const costComparison: Record<string, number> = {};
    for (const modelId of run.models) {
      const modelResults = successfulResults.filter(r => r.modelId === modelId);
      const totalCost = modelResults.reduce((sum, r) => sum + r.cost, 0);
      costComparison[modelId] = totalCost;
    }

    // Latency comparison
    const latencyComparison: Record<string, number> = {};
    for (const modelId of run.models) {
      const modelResults = successfulResults.filter(r => r.modelId === modelId);
      const avgLatency = modelResults.length > 0
        ? modelResults.reduce((sum, r) => sum + r.latencyMs, 0) / modelResults.length
        : 0;
      latencyComparison[modelId] = Math.round(avgLatency);
    }

    // Generate recommendations
    const recommendations: string[] = [];

    if (Object.keys(bestModelByCategory).length > 0) {
      const overallBest = Object.entries(bestModelByCategory)
        .sort(([, a], [, b]) => b.score - a.score)[0];
      recommendations.push(`Best overall model: ${overallBest[1].modelId} (avg score: ${overallBest[1].score.toFixed(2)})`);
    }

    const cheapestModel = Object.entries(costComparison).sort(([, a], [, b]) => a - b)[0];
    if (cheapestModel) {
      recommendations.push(`Most cost-effective: ${cheapestModel[0]} ($${cheapestModel[1].toFixed(4)} total)`);
    }

    const fastestModel = Object.entries(latencyComparison).sort(([, a], [, b]) => a - b)[0];
    if (fastestModel) {
      recommendations.push(`Fastest model: ${fastestModel[0]} (${fastestModel[1]}ms avg)`);
    }

    if (failedResults.length > 0) {
      recommendations.push(`${failedResults.length} runs failed - check model availability and rate limits`);
    }

    return {
      totalTasks: run.tasks.length,
      totalModels: run.models.length,
      completedRuns: successfulResults.length,
      failedRuns: failedResults.length,
      bestModelByCategory,
      costComparison,
      latencyComparison,
      recommendations,
    };
  }

  private async saveBenchmarkRun(run: BenchmarkRun): Promise<void> {
    const supabase = getSupabaseClient(this.env);

    await supabase
      .from('model_benchmarks')
      .insert({
        id: run.id,
        name: run.name,
        tasks: run.tasks,
        models: run.models,
        status: run.status,
        results: run.results,
        summary: run.summary,
        started_at: run.startedAt,
        completed_at: run.completedAt,
      });
  }

  async getBenchmarkRun(runId: string): Promise<BenchmarkRun | null> {
    const supabase = getSupabaseClient(this.env);
    const { data } = await supabase
      .from('model_benchmarks')
      .select('*')
      .eq('id', runId)
      .single();
    return data;
  }

  async listBenchmarkRuns(): Promise<BenchmarkRun[]> {
    const supabase = getSupabaseClient(this.env);
    const { data } = await supabase
      .from('model_benchmarks')
      .select('*')
      .order('started_at', { ascending: false })
      .limit(20);
    return data || [];
  }

  // Quick model comparison for a specific task
  async quickCompare(taskId: string, modelIds: string[]): Promise<BenchmarkResult[]> {
    const task = this.getTask(taskId);
    if (!task) throw new Error(`Task ${taskId} not found`);

    const results: BenchmarkResult[] = [];
    for (const modelId of modelIds) {
      const result = await this.runSingleBenchmark(task, modelId);
      results.push(result);
    }

    return results.sort((a, b) => b.overallScore - a.overallScore);
  }
}

// Custom evaluators for benchmark tasks
export const customEvaluators = {
  validate_score_range: (output: any) => {
    const score = output.score || output.qualificationScore;
    return typeof score === 'number' && score >= 0 && score <= 100;
  },
  validate_email_length: (output: any) => {
    const body = output.body || output.message || '';
    const wordCount = body.split(/\s+/).length;
    return wordCount >= 50 && wordCount <= 200;
  },
  validate_variations: (output: any) => {
    const variations = output.variations || output.ads || [];
    return Array.isArray(variations) && variations.length >= 3;
  },
  validate_format_variety: (output: any) => {
    const items = output.contentCalendar || output.items || [];
    const formats = new Set(items.map((i: any) => i.format || i.type));
    return formats.size >= 3;
  },
};