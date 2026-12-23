import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../lib/api';
import { Bot, Play, Loader2, FileText, Settings, Copy, X } from 'lucide-react';

interface Agent {
  id: string;
  name: string;
  description: string | null;
  role: string;
  instructions: string;
  tools: string[];
  input_schema: Record<string, any>;
  output_schema: Record<string, any>;
  is_active: boolean;
}

interface AgentRun {
  id: string;
  agent_id: string;
  input: Record<string, any>;
  output: Record<string, any> | null;
  status: 'pending' | 'running' | 'completed' | 'failed';
  error_message: string | null;
  tokens_used: number;
  cost: number;
  duration_ms: number;
  created_at: string;
  completed_at: string | null;
  agent_definition: {
    name: string;
    role: string;
  };
}

interface Model {
  id: string;
  provider: string;
  name: string;
  contextWindow: number;
  inputCostPer1k: number;
  outputCostPer1k: number;
  supportsTools: boolean;
  supportsVision: boolean;
}

export function AgentsPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'agents' | 'runs' | 'models'>('agents');
  const [showRunModal, setShowRunModal] = useState(false);
  const [selectedAgent, setSelectedAgent] = useState<Agent | null>(null);
  const [runInput, setRunInput] = useState('{}');

  const { data: agentsData, isLoading: agentsLoading } = useQuery({
    queryKey: ['agents'],
    queryFn: () => apiClient.get<{ agents: Agent[] }>('/agents'),
  });

  const { data: runsData } = useQuery({
    queryKey: ['agent-runs'],
    queryFn: () => apiClient.get<{ runs: AgentRun[] }>('/agents/runs'),
    // Runs finish in the background.
    refetchInterval: (query) => (query.state.data?.runs.some((run) => run.status === 'pending' || run.status === 'running') ? 3000 : false),
  });

  const { data: modelsData } = useQuery({
    queryKey: ['models'],
    queryFn: () => apiClient.get<{ models: Model[] }>('/agents/models'),
  });

  const runAgentMutation = useMutation({
    mutationFn: async ({ agentId, input }: { agentId: string; input: string }) =>
      apiClient.post('/agents/run', { agentId, input: JSON.parse(input) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['agent-runs'] });
      setShowRunModal(false);
      setRunInput('{}');
      setActiveTab('runs');
    },
  });

  const agents = agentsData?.agents || [];
  const runs = runsData?.runs || [];
  const models = modelsData?.models || [];

  const handleRunSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedAgent) {
      runAgentMutation.mutate({ agentId: selectedAgent.id, input: runInput });
    }
  };

  const openRunModal = (agent: Agent) => {
    setSelectedAgent(agent);
    // Pre-fill with example input based on agent's input schema
    const exampleInput = generateExampleInput(agent.input_schema);
    setRunInput(JSON.stringify(exampleInput, null, 2));
    setShowRunModal(true);
  };

  const generateExampleInput = (schema: Record<string, any>): Record<string, any> => {
    const example: Record<string, any> = {};
    if (schema.properties) {
      for (const [key, value] of Object.entries(schema.properties)) {
        const prop = value as any;
        if (prop.enum) {
          example[key] = prop.enum[0];
        } else if (prop.type === 'string') {
          example[key] = prop.example || `Enter ${key}...`;
        } else if (prop.type === 'number') {
          example[key] = prop.example || 0;
        } else if (prop.type === 'boolean') {
          example[key] = false;
        } else if (prop.type === 'array') {
          example[key] = [];
        } else if (prop.type === 'object') {
          example[key] = {};
        }
      }
    }
    return example;
  };

  const formatDuration = (ms: number) => {
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
  };

  const formatCost = (cost: number) => {
    return `$${cost.toFixed(4)}`;
  };

  if (agentsLoading) {
    return (
      <div className="animate-fade-in">
        <div className="page-header">
          <div className="skeleton h-8 w-1/4 mb-2" />
          <div className="skeleton h-4 w-1/2" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((i) => (
            <div key={i} className="card">
              <div className="card-body">
                <div className="skeleton h-4 w-1/4 mb-2" />
                <div className="skeleton h-8 w-1/2" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="animate-fade-in">
      {/* Header */}
      <div className="page-header">
        <h1 className="page-title">AI Agents</h1>
        <p className="page-subtitle">Manage and run AI agents for your growth workflows</p>
      </div>

      {/* Tabs */}
      <div className="tabs mb-6">
        {[
          { id: 'agents', label: 'Agents', icon: Bot },
          { id: 'runs', label: 'Run History', icon: FileText },
          { id: 'models', label: 'Models', icon: Settings },
        ].map((tab) => (
          <button
            key={tab.id}
            className={`tab flex items-center gap-2 ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
          >
            <tab.icon className="w-4 h-4" />
            {tab.label}
          </button>
        ))}
      </div>

      {/* Agents Tab */}
      {activeTab === 'agents' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {agents.map((agent) => (
            <div key={agent.id} className="card hover:shadow-md transition-shadow">
              <div className="card-header flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-secondary/10 rounded-lg flex items-center justify-center">
                    <Bot className="w-5 h-5 text-secondary" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-gray-900">{agent.name}</h3>
                    <p className="text-sm text-gray-500 capitalize">{agent.role}</p>
                  </div>
                </div>
                <span className={`badge ${agent.is_active ? 'badge-success' : 'badge-gray'}`}>
                  {agent.is_active ? 'Active' : 'Inactive'}
                </span>
              </div>
              <div className="card-body">
                <p className="text-sm text-gray-600 mb-4">{agent.description || 'No description provided'}</p>
                <div className="flex flex-wrap gap-2 mb-4">
                  {agent.tools?.slice(0, 4).map((tool, i) => (
                    <span key={i} className="badge badge-gray text-xs">{tool}</span>
                  ))}
                  {agent.tools && agent.tools.length > 4 && (
                    <span className="badge badge-gray text-xs">+{agent.tools.length - 4} more</span>
                  )}
                </div>
                <button
                  className="btn btn-primary w-full"
                  onClick={() => openRunModal(agent)}
                  disabled={runAgentMutation.isPending}
                >
                  {runAgentMutation.isPending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <Play className="w-4 h-4 mr-2" />
                      Run Agent
                    </>
                  )}
                </button>
              </div>
            </div>
          ))}

          {agents.length === 0 && (
            <div className="card border-dashed border-gray-300 col-span-full">
              <div className="card-body flex flex-col items-center justify-center py-12 text-center">
                <Bot className="w-16 h-16 text-gray-300 mb-4" />
                <h3 className="font-semibold text-gray-900">No agents configured</h3>
                <p className="text-gray-500 mt-1">AI agents will appear here once configured by an administrator</p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Runs Tab */}
      {activeTab === 'runs' && (
        <div className="card">
          <div className="table-container">
            <table className="table">
              <thead>
                <tr>
                  <th>Agent</th>
                  <th>Status</th>
                  <th>Input</th>
                  <th>Tokens</th>
                  <th>Cost</th>
                  <th>Duration</th>
                  <th>Started</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {runs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-center py-12">
                      <div className="empty-state">
                        <FileText className="empty-state-icon" />
                        <h3 className="empty-state-title">No agent runs yet</h3>
                        <p className="empty-state-description">Run an agent from the Agents tab to see history here</p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  runs.map((run) => (
                    <tr key={run.id}>
                      <td>
                        <div>
                          <p className="font-medium text-gray-900">{run.agent_definition.name}</p>
                          <p className="text-xs text-gray-500">{run.agent_definition.role}</p>
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${
                          run.status === 'completed' ? 'badge-success' :
                          run.status === 'running' ? 'badge-primary' :
                          run.status === 'failed' ? 'badge-danger' :
                          'badge-gray'
                        }`}>
                          {run.status}
                        </span>
                      </td>
                      <td className="max-w-xs">
                        <pre className="text-xs text-gray-500 truncate">{JSON.stringify(run.input).slice(0, 100)}...</pre>
                      </td>
                      <td className="font-mono text-sm">{run.tokens_used.toLocaleString()}</td>
                      <td className="font-mono text-sm">{formatCost(run.cost)}</td>
                      <td className="font-mono text-sm">{formatDuration(run.duration_ms)}</td>
                      <td className="text-sm text-gray-500">{new Date(run.created_at).toLocaleString()}</td>
                      <td className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          {run.status === 'completed' && run.output && (
                            <button
                              className="btn btn-ghost btn-sm"
                              onClick={() => navigator.clipboard.writeText(JSON.stringify(run.output, null, 2))}
                              title="Copy output"
                            >
                              <Copy className="w-4 h-4" />
                            </button>
                          )}
                          {run.status === 'failed' && run.error_message && (
                            <span className="text-xs text-danger" title={run.error_message}>
                              {run.error_message.slice(0, 50)}...
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Models Tab */}
      {activeTab === 'models' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {models.map((model) => (
            <div key={model.id} className="card">
              <div className="card-header flex items-center justify-between">
                <div>
                  <h3 className="font-semibold text-gray-900">{model.name}</h3>
                  <p className="text-sm text-gray-500 capitalize">{model.provider}</p>
                </div>
                <span className="badge badge-gray">{model.id}</span>
              </div>
              <div className="card-body space-y-3">
                <div className="flex justify-between text-sm">
                  <span className="text-gray-500">Context Window</span>
                  <span className="font-medium">{model.contextWindow.toLocaleString()} tokens</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-gray-500">Input Cost</span>
                  <span className="font-medium">${model.inputCostPer1k}/1k tokens</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-gray-500">Output Cost</span>
                  <span className="font-medium">${model.outputCostPer1k}/1k tokens</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {model.supportsTools && <span className="badge badge-success text-xs">Tools</span>}
                  {model.supportsVision && <span className="badge badge-primary text-xs">Vision</span>}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Run Modal */}
      {showRunModal && selectedAgent && (
        <div className="modal-overlay" onClick={() => setShowRunModal(false)}>
          <div className="modal max-w-3xl" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="text-lg font-semibold text-gray-900">Run Agent: {selectedAgent.name}</h2>
              <button className="p-2 rounded-lg hover:bg-gray-100" onClick={() => setShowRunModal(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleRunSubmit} className="modal-body space-y-4 max-h-[80vh] overflow-y-auto">
              <div>
                <label className="label">Agent Role</label>
                <p className="text-sm text-gray-600">{selectedAgent.role}</p>
              </div>
              <div>
                <label className="label">Description</label>
                <p className="text-sm text-gray-600">{selectedAgent.description || 'No description'}</p>
              </div>
              <div>
                <label htmlFor="runInput" className="label">Input (JSON)</label>
                <textarea
                  id="runInput"
                  value={runInput}
                  onChange={(e) => setRunInput(e.target.value)}
                  className="textarea font-mono text-sm"
                  rows={15}
                  placeholder='{"key": "value"}'
                />
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowRunModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={runAgentMutation.isPending}>
                  {runAgentMutation.isPending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <Play className="w-4 h-4 mr-2" />
                      Run Agent
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}