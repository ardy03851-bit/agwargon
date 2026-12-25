/**
 * AGwargon shared contracts — used by the Electron main process, the preload
 * bridge and the React renderer. Keep this file dependency-free.
 */

/* ---------------------------------- core ---------------------------------- */

export type ProviderKind = 'openai' | 'anthropic' | 'google' | 'openai-compatible';

export type ReasoningStyle = 'none' | 'openai' | 'anthropic' | 'google';

export type AuthStyle = 'bearer' | 'x-api-key' | 'header' | 'query' | 'none';

export interface ModelConfig {
  id: string;
  label: string;
  /** Context window in tokens, used for the usage meter. */
  contextWindow?: number;
  maxOutput?: number;
  supportsTools?: boolean;
  supportsVision?: boolean;
  supportsReasoning?: boolean;
  reasoningStyle?: ReasoningStyle;
  /** Per-model cooldown override in ms. */
  cooldownMs?: number;
  description?: string;
  isCustom?: boolean;
  addedAt?: number;
}

export interface ProviderConfig {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  /** Vault key that stores the API key, e.g. "provider.openai". */
  secretKey: string;
  headers?: Record<string, string>;
  /** Extra JSON merged into the request body (advanced providers). */
  extraBody?: string;
  authStyle?: AuthStyle;
  models: ModelConfig[];
  cooldownMs?: number;
  enabled: boolean;
  isCustom?: boolean;
  /** "slug:openai" or "domain:openai.com" or a data URI. */
  logo?: string;
  website?: string;
  docsUrl?: string;
  notes?: string;
  createdAt: number;
  /* Hydrated by the settings service for the UI. */
  hasKey?: boolean;
  keyHint?: string;
}

export type SearchProviderKind =
  | 'redai' | 'brave' | 'tavily' | 'serper' | 'exa'
  | 'duckduckgo' | 'searxng' | 'google_cse' | 'perplexity' | 'custom';

export interface SearchProviderConfig {
  id: string;
  name: string;
  kind: SearchProviderKind;
  baseUrl: string;
  secretKey?: string;
  enabled: boolean;
  options?: {
    country?: string;
    depth?: 'basic' | 'advanced';
    cx?: string;
    [key: string]: unknown;
  };
  logo?: string;
  notes?: string;
  createdAt: number;
  hasKey?: boolean;
  keyHint?: string;
}

export type McpTransport = 'stdio' | 'http';

export interface McpServerConfig {
  id: string;
  name: string;
  transport: McpTransport;
  /** stdio */
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  /** http / streamable HTTP */
  url?: string;
  headers?: Record<string, string>;
  enabled: boolean;
  autoStart?: boolean;
  description?: string;
  logo?: string;
  createdAt: number;
  status?: 'idle' | 'connecting' | 'ready' | 'error';
  error?: string;
  toolCount?: number;
}

/* ---------------------------------- tools --------------------------------- */

export type ToolRisk = 'safe' | 'write' | 'danger';

export interface ToolInfo {
  name: string;
  description: string;
  category: string;
  risk: ToolRisk;
  core?: boolean;
  parameters?: Record<string, unknown>;
}

export interface LlmToolFunction {
  name: string;
  description: string;
  parameters: Record<string, any>;
}

export interface LlmToolSchema {
  type: 'function';
  function: LlmToolFunction;
}

export interface ToolRunRequest {
  name: string;
  args: Record<string, any>;
  callId?: string;
  chatId?: string;
}

export interface ToolRunResult {
  ok: boolean;
  name: string;
  result?: unknown;
  error?: string;
  durationMs: number;
  denied?: boolean;
  risk?: ToolRisk;
}

/* --------------------------------- stream --------------------------------- */

export interface Usage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  cachedTokens?: number;
}

export interface LlmToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  reasoning?: string;
  toolCalls?: LlmToolCall[];
  toolCallId?: string;
  name?: string;
}

export interface StreamRequest {
  requestId: string;
  providerId: string;
  modelId: string;
  messages: LlmMessage[];
  system?: string;
  tools?: LlmToolSchema[];
  temperature?: number;
  maxTokens?: number;
  reasoning?: 'none' | 'low' | 'medium' | 'high';
}

/** Final state of a streamed request, returned with the IPC call itself so no
 * terminal event can be lost while the renderer unsubscribes. */
export interface LlmStreamResult {
  ok: boolean;
  text?: string;
  reasoning?: string;
  toolCalls?: LlmToolCall[];
  usage?: Usage;
  finishReason?: string;
  error?: string;
}

export type StreamEvent =
  | { requestId: string; type: 'start'; at: number }
  | { requestId: string; type: 'text'; delta: string }
  | { requestId: string; type: 'reasoning'; delta: string }
  | { requestId: string; type: 'tool_calls'; calls: LlmToolCall[] }
  | { requestId: string; type: 'usage'; usage: Usage }
  | { requestId: string; type: 'cooldown'; until: number; reason?: string; attempt?: number }
  | { requestId: string; type: 'done'; finishReason?: string }
  | { requestId: string; type: 'error'; message: string; retryable?: boolean; status?: number };

export interface ProviderTestResult {
  ok: boolean;
  message: string;
  models?: string[];
  latencyMs?: number;
}

/* ---------------------------------- chats --------------------------------- */

export type ThoughtLevelId = 'instant' | 'low' | 'medium' | 'high' | 'ultra' | 'super';

export interface ThoughtLevel {
  id: ThoughtLevelId;
  label: string;
  short: string;
  description: string;
  /** Reasoning token budget hint. */
  budget: number;
  color: string;
  glow: string;
}

export type ToolCallStatus = 'pending' | 'running' | 'awaiting' | 'done' | 'error' | 'denied';

export interface ToolCallRecord {
  id: string;
  name: string;
  args: Record<string, any>;
  status: ToolCallStatus;
  result?: string;
  error?: string;
  risk?: ToolRisk;
  startedAt?: number;
  endedAt?: number;
  durationMs?: number;
}

export type StepKind = 'thinking' | 'text' | 'tool' | 'cooldown' | 'error' | 'super' | 'plan';

export interface AgentStep {
  id: string;
  kind: StepKind;
  label: string;
  detail?: string;
  at: number;
  status?: 'running' | 'done' | 'error';
  /** Tool call this step reports on, so repeated tool names stay unambiguous. */
  callId?: string;
}

/** Ordered presentation blocks for an assistant turn. Text and tool activity
 * stay interleaved in the order the agent produced them. */
export type MessageBlock =
  | { id: string; kind: 'text'; text: string }
  | { id: string; kind: 'tool'; callId: string };

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  reasoning?: string;
  createdAt: number;
  providerId?: string;
  modelId?: string;
  modelLabel?: string;
  toolCalls?: ToolCallRecord[];
  blocks?: MessageBlock[];
  steps?: AgentStep[];
  usage?: Usage;
  error?: string;
  stopped?: boolean;
  thoughtLevel?: ThoughtLevelId;
  superMode?: boolean;
  durationMs?: number;
  hidden?: boolean;
  attachments?: { name: string; path?: string; kind?: string }[];
}

export interface Project {
  id: string;
  name: string;
  description?: string;
  path?: string;
  color?: string;
  createdAt: number;
}

export interface Chat {
  id: string;
  title: string;
  messages: ChatMessage[];
  projectId?: string;
  providerId?: string;
  modelId?: string;
  pinned?: boolean;
  archived?: boolean;
  createdAt: number;
  updatedAt: number;
}

/* -------------------------------- settings -------------------------------- */

export interface ToolSettings {
  /** Explicitly enabled tool names; empty means "all available". */
  enabled: string[];
  disabled: string[];
  approvalMode: 'auto' | 'confirm' | 'strict';
  allowShell: boolean;
  allowNetwork: boolean;
  /** Expose every tool schema to the model instead of the gateway. */
  exposeAll?: boolean;
}

export interface AppearanceSettings {
  density: 'comfortable' | 'compact';
  motion: 'full' | 'reduced';
  asciiEffects: boolean;
  showActivity: boolean;
  codeFontSize: number;
  accent?: string;
}

export interface AppSettings {
  version: number;
  providers: ProviderConfig[];
  activeProviderId: string;
  activeModelId: string;
  mcpServers: McpServerConfig[];
  searchProviders: SearchProviderConfig[];
  activeSearchId: string;
  searchEnabled: boolean;
  thoughtLevel: ThoughtLevelId;
  superMode: boolean;
  defaultCooldownMs: number;
  /** Wait out provider rate limits and resume automatically instead of surfacing an error. */
  cooldownWait: boolean;
  /** How many times a rate-limited request may pause and retry. */
  cooldownMaxRetries: number;
  maxAgentSteps: number;
  superMaxSteps: number;
  temperature: number;
  maxTokens: number;
  systemPrompt: string;
  projects: Project[];
  workspaceDir: string;
  tools: ToolSettings;
  appearance: AppearanceSettings;
  data: { autoSave: boolean; telemetry: boolean };
  onboardingComplete: boolean;
  updatedAt: number;
}

/* ---------------------------------- misc ---------------------------------- */

export interface LogoSuggestion {
  query: string;
  source: 'slug' | 'domain' | 'generated';
  dataUri: string;
}

export interface SearchResultItem {
  title: string;
  url: string;
  snippet: string;
  source?: string;
  published?: string;
  meta?: Record<string, string | number | null | undefined>;
}

export interface AppInfo {
  name: string;
  version: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
  userData: string;
  workspace: string;
}

export interface McpStatusEvent {
  serverId: string;
  status: 'idle' | 'connecting' | 'ready' | 'error';
  error?: string;
  tools?: { name: string; description?: string }[];
}
