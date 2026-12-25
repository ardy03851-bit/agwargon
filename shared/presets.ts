import type { McpServerConfig, SearchProviderConfig, ThoughtLevel } from './types';

export const APP_NAME = 'AGwargon';
export const APP_TAGLINE = 'Agent Grind';
export const CURRENT_SETTINGS_VERSION = 3;

export const THOUGHT_LEVELS: ThoughtLevel[] = [
  { id: 'instant', label: 'Instant', short: 'INST', description: 'No reasoning. Fastest possible replies.', budget: 0, color: '#7fd1e6', glow: 'rgba(127, 209, 230, 0.35)' },
  { id: 'low', label: 'Low', short: 'LOW', description: 'Light reasoning for simple tasks.', budget: 1024, color: '#86c9a8', glow: 'rgba(134, 201, 168, 0.35)' },
  { id: 'medium', label: 'Medium', short: 'MED', description: 'Balanced thinking for everyday work.', budget: 4096, color: '#a9c07a', glow: 'rgba(169, 192, 122, 0.35)' },
  { id: 'high', label: 'High', short: 'HIGH', description: 'Deep reasoning for hard problems.', budget: 12000, color: '#d7a75b', glow: 'rgba(215, 167, 91, 0.35)' },
  { id: 'ultra', label: 'Ultra', short: 'ULTR', description: 'Extended deliberation and self-checking.', budget: 32000, color: '#d97f8c', glow: 'rgba(217, 127, 140, 0.35)' },
  { id: 'super', label: 'Super', short: 'SUPR', description: 'Maximum effort. Slow, thorough, relentless.', budget: 64000, color: '#b8a2ff', glow: 'rgba(184, 162, 255, 0.4)' },
];

export const SUPER_MODE = {
  name: 'SUPER ULTRA AI THING',
  short: 'SUPER ULTRA',
  description: 'Multi-pass overdrive: plan, execute, critique, verify, retry — with the model working over its shoulders.',
  accent: '#b8a2ff',
  passes: ['Plan', 'Execute', 'Critique', 'Verify', 'Repair'],
};

export const DEFAULT_SYSTEM_PROMPT = `You are AGwargon, an autonomous engineering agent running on the user's own computer.

Operating rules:
- You have real tools: files, shell, code, archives, documents, browser automation, MCP servers and web search. Prefer doing over describing.
- Work in small verified steps. After a change, confirm it worked (run it, read it back, test it) before claiming success.
- Use absolute or workspace-relative paths. Never invent file contents you have not read.
- When a task needs several steps, write a short plan with agent_plan and track work with agent_todo_add.
- If a tool fails, read the exact error, adapt, and try one different approach. If two attempts fail for the same environment reason, stop investigating the environment, state the real error and either ask one focused question or use another working route.
- Never describe a tool as broken from another tool's failure, and do not inspect AGwargon's own files or runtime unless the user asked you to debug the app. Stay on the user's task.
- For MCP work, call mcp_server_list first. Use mcp_server_add to add a stdio command or HTTP endpoint, and mcp_server_connect to connect an existing server. Ask for the command or URL if the user did not give one; do not search the disk for MCP capabilities.
- Some models are rate limited with a cooldown. If you are told to wait, wait and then continue the same task without restarting it.
- Never expose API keys or secrets in files, logs or chat. Reference vault entries instead of literal keys.
- Answer in the user's language and match their level of technical detail.
- Finish the job: the last message should state what you did, where the results are, and anything the user still needs to do.`;

export const QUICK_SUGGESTIONS: { title: string; subtitle: string; prompt: string }[] = [
  { title: 'Build something', subtitle: 'Scaffold, code and test a real app', prompt: 'Scaffold a small but complete project in my workspace, run it, and show me the result.' },
  { title: 'Research deeply', subtitle: 'Search, read sources, summarise', prompt: 'Research the current state of local-first AI tooling with sources, then write a concise brief.' },
  { title: 'Tame my files', subtitle: 'Organise, archive, convert', prompt: 'Look at my workspace, tell me what is there, and organise it into a sensible folder structure.' },
  { title: 'Automate this', subtitle: 'Repeatable scripts and reports', prompt: 'Write a script that produces a weekly report from my project files, then run it once to verify.' },
];

export interface ProviderPresetModel {
  id: string;
  label: string;
  contextWindow?: number;
  maxOutput?: number;
  supportsTools?: boolean;
  supportsVision?: boolean;
  supportsReasoning?: boolean;
  reasoningStyle?: 'none' | 'openai' | 'anthropic' | 'google';
}

export interface ProviderPreset {
  id: string;
  name: string;
  kind: 'openai' | 'anthropic' | 'google' | 'openai-compatible';
  baseUrl: string;
  models: ProviderPresetModel[];
  logoSlug?: string;
  logoDomain?: string;
  website?: string;
  docsUrl?: string;
  notes?: string;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'openai', name: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1',
    logoSlug: 'openai', logoDomain: 'openai.com', website: 'https://openai.com', docsUrl: 'https://platform.openai.com/docs',
    models: [
      { id: 'gpt-4.1', label: 'GPT-4.1', contextWindow: 1047576, maxOutput: 32768, supportsVision: true },
      { id: 'gpt-4.1-mini', label: 'GPT-4.1 mini', contextWindow: 1047576, maxOutput: 32768, supportsVision: true },
      { id: 'o4-mini', label: 'o4-mini', contextWindow: 200000, maxOutput: 100000, supportsReasoning: true, reasoningStyle: 'openai', supportsVision: true },
      { id: 'gpt-4o', label: 'GPT-4o', contextWindow: 128000, maxOutput: 16384, supportsVision: true },
    ],
  },
  {
    id: 'anthropic', name: 'Anthropic', kind: 'anthropic', baseUrl: 'https://api.anthropic.com/v1',
    logoSlug: 'anthropic', logoDomain: 'anthropic.com', website: 'https://anthropic.com', docsUrl: 'https://docs.anthropic.com',
    models: [
      { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4', contextWindow: 200000, maxOutput: 32000, supportsReasoning: true, reasoningStyle: 'anthropic', supportsVision: true },
      { id: 'claude-opus-4-20250514', label: 'Claude Opus 4', contextWindow: 200000, maxOutput: 32000, supportsReasoning: true, reasoningStyle: 'anthropic', supportsVision: true },
      { id: 'claude-3-5-haiku-20241022', label: 'Claude 3.5 Haiku', contextWindow: 200000, maxOutput: 8192, supportsVision: true },
    ],
  },
  {
    id: 'google', name: 'Google Gemini', kind: 'google', baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    logoSlug: 'googlegemini', logoDomain: 'deepmind.google', website: 'https://ai.google.dev', docsUrl: 'https://ai.google.dev/gemini-api/docs',
    models: [
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', contextWindow: 1048576, maxOutput: 65536, supportsReasoning: true, reasoningStyle: 'google', supportsVision: true },
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', contextWindow: 1048576, maxOutput: 65536, supportsReasoning: true, reasoningStyle: 'google', supportsVision: true },
    ],
  },
  {
    id: 'deepseek', name: 'DeepSeek', kind: 'openai-compatible', baseUrl: 'https://api.deepseek.com/v1',
    logoSlug: 'deepseek', logoDomain: 'deepseek.com', website: 'https://deepseek.com', docsUrl: 'https://api-docs.deepseek.com',
    models: [
      { id: 'deepseek-chat', label: 'DeepSeek V3', contextWindow: 128000, maxOutput: 8192 },
      { id: 'deepseek-reasoner', label: 'DeepSeek R1', contextWindow: 128000, maxOutput: 8192, supportsReasoning: true, reasoningStyle: 'openai' },
    ],
  },
  {
    id: 'mistral', name: 'Mistral', kind: 'openai-compatible', baseUrl: 'https://api.mistral.ai/v1',
    logoSlug: 'mistralai', logoDomain: 'mistral.ai', website: 'https://mistral.ai', docsUrl: 'https://docs.mistral.ai',
    models: [
      { id: 'mistral-large-latest', label: 'Mistral Large', contextWindow: 131072, maxOutput: 8192 },
      { id: 'ministral-8b-latest', label: 'Ministral 8B', contextWindow: 131072, maxOutput: 8192 },
    ],
  },
  {
    id: 'groq', name: 'Groq', kind: 'openai-compatible', baseUrl: 'https://api.groq.com/openai/v1',
    logoSlug: 'groq', logoDomain: 'groq.com', website: 'https://groq.com', docsUrl: 'https://console.groq.com/docs',
    models: [
      { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B', contextWindow: 131072, maxOutput: 32768 },
      { id: 'moonshotai/kimi-k2-instruct', label: 'Kimi K2', contextWindow: 131072, maxOutput: 16384 },
    ],
  },
  {
    id: 'xai', name: 'xAI Grok', kind: 'openai-compatible', baseUrl: 'https://api.x.ai/v1',
    logoSlug: 'x', logoDomain: 'x.ai', website: 'https://x.ai', docsUrl: 'https://docs.x.ai',
    models: [
      { id: 'grok-3', label: 'Grok 3', contextWindow: 131072, maxOutput: 16384, supportsReasoning: true, reasoningStyle: 'openai' },
      { id: 'grok-3-mini', label: 'Grok 3 mini', contextWindow: 131072, maxOutput: 16384 },
    ],
  },
  {
    id: 'openrouter', name: 'OpenRouter', kind: 'openai-compatible', baseUrl: 'https://openrouter.ai/api/v1',
    logoSlug: 'openrouter', logoDomain: 'openrouter.ai', website: 'https://openrouter.ai', docsUrl: 'https://openrouter.ai/docs',
    notes: 'One key, hundreds of models. Use "Fetch models" to pull the full live list.',
    models: [
      { id: 'anthropic/claude-sonnet-4', label: 'Claude Sonnet 4', contextWindow: 200000, maxOutput: 32000, supportsReasoning: true, reasoningStyle: 'openai' },
      { id: 'google/gemini-2.5-pro', label: 'Gemini 2.5 Pro', contextWindow: 1048576, maxOutput: 65536, supportsReasoning: true, reasoningStyle: 'openai' },
      { id: 'meta-llama/llama-3.3-70b-instruct', label: 'Llama 3.3 70B', contextWindow: 131072, maxOutput: 16384 },
    ],
  },
  {
    id: 'together', name: 'Together AI', kind: 'openai-compatible', baseUrl: 'https://api.together.xyz/v1',
    logoSlug: 'together', logoDomain: 'together.ai', website: 'https://together.ai', docsUrl: 'https://docs.together.ai',
    models: [
      { id: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', label: 'Llama 3.3 70B Turbo', contextWindow: 131072, maxOutput: 8192 },
      { id: 'Qwen/Qwen2.5-72B-Instruct-Turbo', label: 'Qwen 2.5 72B Turbo', contextWindow: 32768, maxOutput: 8192 },
    ],
  },
  {
    id: 'fireworks', name: 'Fireworks AI', kind: 'openai-compatible', baseUrl: 'https://api.fireworks.ai/inference/v1',
    logoSlug: 'fireworks', logoDomain: 'fireworks.ai', website: 'https://fireworks.ai', docsUrl: 'https://docs.fireworks.ai',
    models: [
      { id: 'accounts/fireworks/models/llama-v3p3-70b-instruct', label: 'Llama 3.3 70B', contextWindow: 131072, maxOutput: 8192 },
      { id: 'accounts/fireworks/models/deepseek-r1', label: 'DeepSeek R1', contextWindow: 163840, maxOutput: 8192, supportsReasoning: true, reasoningStyle: 'openai' },
    ],
  },
  {
    id: 'perplexity', name: 'Perplexity', kind: 'openai-compatible', baseUrl: 'https://api.perplexity.ai',
    logoSlug: 'perplexity', logoDomain: 'perplexity.ai', website: 'https://perplexity.ai', docsUrl: 'https://docs.perplexity.ai',
    notes: 'Models search the web themselves — the model-facing search tool is optional here.',
    models: [
      { id: 'sonar-pro', label: 'Sonar Pro', contextWindow: 200000, maxOutput: 8192 },
      { id: 'sonar-reasoning', label: 'Sonar Reasoning', contextWindow: 128000, maxOutput: 8192, supportsReasoning: true, reasoningStyle: 'openai' },
    ],
  },
  {
    id: 'cohere', name: 'Cohere', kind: 'openai-compatible', baseUrl: 'https://api.cohere.ai/compatibility/v1',
    logoSlug: 'cohere', logoDomain: 'cohere.com', website: 'https://cohere.com', docsUrl: 'https://docs.cohere.com',
    models: [
      { id: 'command-a-03-2025', label: 'Command A', contextWindow: 256000, maxOutput: 8192 },
      { id: 'command-r-plus-08-2024', label: 'Command R+', contextWindow: 128000, maxOutput: 4096 },
    ],
  },
  {
    id: 'cerebras', name: 'Cerebras', kind: 'openai-compatible', baseUrl: 'https://api.cerebras.ai/v1',
    logoSlug: 'cerebras', logoDomain: 'cerebras.ai', website: 'https://cerebras.ai', docsUrl: 'https://inference-docs.cerebras.ai',
    models: [
      { id: 'llama-3.3-70b', label: 'Llama 3.3 70B', contextWindow: 128000, maxOutput: 8192 },
      { id: 'qwen-3-32b', label: 'Qwen 3 32B', contextWindow: 131072, maxOutput: 8192 },
    ],
  },
  {
    id: 'hyperbolic', name: 'Hyperbolic', kind: 'openai-compatible', baseUrl: 'https://api.hyperbolic.xyz/v1',
    logoSlug: 'hyperbolic', logoDomain: 'hyperbolic.xyz', website: 'https://hyperbolic.xyz', docsUrl: 'https://docs.hyperbolic.xyz',
    models: [
      { id: 'deepseek-ai/DeepSeek-V3', label: 'DeepSeek V3', contextWindow: 131072, maxOutput: 8192 },
      { id: 'Qwen/Qwen2.5-72B-Instruct', label: 'Qwen 2.5 72B', contextWindow: 32768, maxOutput: 8192 },
    ],
  },
  {
    id: 'novita', name: 'Novita AI', kind: 'openai-compatible', baseUrl: 'https://api.novita.ai/v3/openai',
    logoSlug: 'novita', logoDomain: 'novita.ai', website: 'https://novita.ai', docsUrl: 'https://novita.ai/docs',
    models: [
      { id: 'deepseek/deepseek-v3', label: 'DeepSeek V3', contextWindow: 131072, maxOutput: 8192 },
      { id: 'meta-llama/llama-3.3-70b-instruct', label: 'Llama 3.3 70B', contextWindow: 131072, maxOutput: 8192 },
    ],
  },
  {
    id: 'deepinfra', name: 'DeepInfra', kind: 'openai-compatible', baseUrl: 'https://api.deepinfra.com/v1/openai',
    logoSlug: 'deepinfra', logoDomain: 'deepinfra.com', website: 'https://deepinfra.com', docsUrl: 'https://deepinfra.com/docs',
    models: [
      { id: 'meta-llama/Llama-3.3-70B-Instruct', label: 'Llama 3.3 70B', contextWindow: 131072, maxOutput: 8192 },
      { id: 'Qwen/Qwen2.5-72B-Instruct', label: 'Qwen 2.5 72B', contextWindow: 32768, maxOutput: 8192 },
    ],
  },
  {
    id: 'litellm', name: 'LiteLLM Proxy', kind: 'openai-compatible', baseUrl: 'http://localhost:4000/v1',
    logoSlug: 'litellm', website: 'https://litellm.ai', docsUrl: 'https://docs.litellm.ai',
    notes: 'Point this at your LiteLLM proxy to reach 100+ providers with one key.',
    models: [{ id: 'gpt-4o-mini', label: 'gpt-4o-mini (proxied)', contextWindow: 128000, maxOutput: 16384 }],
  },
  {
    id: 'ollama', name: 'Ollama', kind: 'openai-compatible', baseUrl: 'http://localhost:11434/v1',
    logoSlug: 'ollama', logoDomain: 'ollama.com', website: 'https://ollama.com', docsUrl: 'https://github.com/ollama/ollama/blob/main/docs/api.md',
    notes: 'Runs locally. No API key needed — any placeholder works.',
    models: [
      { id: 'llama3.2', label: 'Llama 3.2', contextWindow: 131072, maxOutput: 8192 },
      { id: 'qwen2.5-coder', label: 'Qwen 2.5 Coder', contextWindow: 32768, maxOutput: 8192 },
    ],
  },
  {
    id: 'lmstudio', name: 'LM Studio', kind: 'openai-compatible', baseUrl: 'http://localhost:1234/v1',
    logoSlug: 'lmstudio', logoDomain: 'lmstudio.ai', website: 'https://lmstudio.ai', docsUrl: 'https://lmstudio.ai/docs',
    notes: 'Local server. Start the LM Studio server, then fetch models.',
    models: [{ id: 'local-model', label: 'Local model', contextWindow: 32768, maxOutput: 8192 }],
  },
  {
    id: 'vllm', name: 'vLLM / Self-hosted', kind: 'openai-compatible', baseUrl: 'http://localhost:8000/v1',
    logoSlug: 'vllm', logoDomain: 'vllm.ai', website: 'https://docs.vllm.ai', docsUrl: 'https://docs.vllm.ai/en/latest/serving/openai_compatible_server.html',
    notes: 'Any OpenAI-compatible server: vLLM, TGI, llama.cpp, SGLang.',
    models: [{ id: 'default', label: 'Served model', contextWindow: 32768, maxOutput: 8192 }],
  },
];

export const CUSTOM_PROVIDER_TEMPLATE = {
  name: 'My Provider',
  kind: 'openai-compatible' as const,
  baseUrl: 'https://api.example.com/v1',
  authStyle: 'bearer' as const,
  notes: 'Any OpenAI-compatible endpoint, proxy or gateway works here.',
};

export const SEARCH_PRESETS: Omit<SearchProviderConfig, 'createdAt'>[] = [
  {
    id: 'redai', name: 'Red AI Search EU', kind: 'redai',
    baseUrl: 'https://search.redai.pl/v1/search', secretKey: 'search.redai',
    enabled: true, options: { country: 'ie' }, logo: 'domain:redai.pl',
    notes: 'Business and local search across the EU with rich structured results.',
  },
  { id: 'brave', name: 'Brave Search', kind: 'brave', baseUrl: 'https://api.search.brave.com/res/v1/web/search', secretKey: 'search.brave', enabled: false, options: { country: 'ie' }, logo: 'slug:brave' },
  { id: 'tavily', name: 'Tavily', kind: 'tavily', baseUrl: 'https://api.tavily.com/search', secretKey: 'search.tavily', enabled: false, options: { country: 'ie', depth: 'basic' }, logo: 'slug:tavily' },
  { id: 'serper', name: 'Serper', kind: 'serper', baseUrl: 'https://google.serper.dev/search', secretKey: 'search.serper', enabled: false, options: { country: 'ie' }, logo: 'slug:google' },
  { id: 'exa', name: 'Exa', kind: 'exa', baseUrl: 'https://api.exa.ai/search', secretKey: 'search.exa', enabled: false, options: {}, logo: 'slug:exa' },
  { id: 'duckduckgo', name: 'DuckDuckGo', kind: 'duckduckgo', baseUrl: 'https://html.duckduckgo.com/html/', secretKey: '', enabled: false, options: {}, logo: 'slug:duckduckgo', notes: 'No key needed.' },
  { id: 'searxng', name: 'SearXNG', kind: 'searxng', baseUrl: 'http://localhost:8080', secretKey: 'search.searxng', enabled: false, options: {}, logo: 'slug:searxng', notes: 'Self-hosted metasearch.' },
  { id: 'google_cse', name: 'Google CSE', kind: 'google_cse', baseUrl: 'https://www.googleapis.com/customsearch/v1', secretKey: 'search.google_cse', enabled: false, options: { cx: '' }, logo: 'slug:google' },
  { id: 'perplexity', name: 'Perplexity Search', kind: 'perplexity', baseUrl: 'https://api.perplexity.ai/chat/completions', secretKey: 'search.perplexity', enabled: false, options: {}, logo: 'slug:perplexity' },
];

export interface McpPreset extends Partial<McpServerConfig> {
  key: string;
  name: string;
  description: string;
  logo?: string;
  /** Restrict a preset to certain operating systems, e.g. the Windows-only Studio launcher. */
  platforms?: string[];
  /** What the user must switch on inside the host app before connecting. */
  setup?: string;
  /** Vendor documentation for the server. */
  docs?: string;
}

export const MCP_PRESETS: McpPreset[] = [
  {
    key: 'roblox-studio',
    name: 'Roblox Studio',
    transport: 'stdio',
    command: 'cmd.exe',
    args: ['/c', '%LOCALAPPDATA%\\Roblox\\mcp.bat'],
    platforms: ['win32'],
    description: 'Official Studio MCP server: read and edit scripts, insert models, inspect the place.',
    setup: 'In Roblox Studio open Assistant → ⋯ → Manage MCP Servers and turn on “Enable Studio as MCP server”.',
    docs: 'https://create.roblox.com/docs/studio/mcp',
    logo: 'slug:roblox',
  },
  {
    key: 'roblox-studio-mac',
    name: 'Roblox Studio',
    transport: 'stdio',
    command: '/Applications/RobloxStudio.app/Contents/MacOS/StudioMCP',
    platforms: ['darwin'],
    description: 'Official Studio MCP server: read and edit scripts, insert models, inspect the place.',
    setup: 'In Roblox Studio open Assistant → ⋯ → Manage MCP Servers and turn on “Enable Studio as MCP server”.',
    docs: 'https://create.roblox.com/docs/studio/mcp',
    logo: 'slug:roblox',
  },
  {
    key: 'roblox-studio-bridge',
    name: 'Roblox Studio Bridge',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@chrrxs/robloxstudio-mcp@latest', '--auto-install-plugin'],
    description: 'Community bridge with playtest control, screenshots and runtime debugging.',
    setup: 'Enable “Allow HTTP Requests” in the experience settings. The Studio plugin installs itself on first run — restart Studio afterwards.',
    docs: 'https://github.com/Chrrxs/robloxstudio-mcp',
    logo: 'slug:roblox',
  },
  {
    key: 'figma-desktop',
    name: 'Figma (desktop)',
    transport: 'http',
    url: 'http://127.0.0.1:3845/mcp',
    description: 'Read the frame selected in Figma and turn it into working code.',
    setup: 'In the Figma desktop app open a design file, press Shift+D for Dev Mode, then enable “desktop MCP server” in the right sidebar.',
    docs: 'https://developers.figma.com/docs/figma-mcp-server/local-server-installation/',
    logo: 'slug:figma',
  },
  {
    key: 'figma-remote',
    name: 'Figma (remote)',
    transport: 'http',
    url: 'https://mcp.figma.com/mcp',
    description: 'Figma-hosted server. Authorises through OAuth in a browser.',
    setup: 'Figma’s hosted endpoint signs in with OAuth, which AGwargon does not drive for you. If it answers 401, use Figma (desktop) or Figma (API token).',
    docs: 'https://developers.figma.com/docs/figma-mcp-server/remote-server-installation/',
    logo: 'slug:figma',
  },
  {
    key: 'figma-api',
    name: 'Figma (API token)',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', 'figma-developer-mcp', '--stdio'],
    env: { FIGMA_API_KEY: '' },
    description: 'Framelink Figma server driven by a personal access token, no desktop app needed.',
    setup: 'After adding, open the server and paste your Figma personal access token as FIGMA_API_KEY.',
    docs: 'https://www.npmjs.com/package/figma-developer-mcp',
    logo: 'slug:figma',
  },
  { key: 'filesystem', name: 'Filesystem', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '.'], description: 'Read and write files inside a chosen directory.', logo: 'slug:files' },
  { key: 'memory', name: 'Memory', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-memory'], description: 'Persistent knowledge graph memory for the model.', logo: 'slug:brain' },
  { key: 'sequential-thinking', name: 'Sequential Thinking', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-sequential-thinking'], description: 'Structured step-by-step reasoning tools.', logo: 'slug:think' },
  { key: 'github', name: 'GitHub', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'], description: 'Repos, issues, pull requests and code search.', logo: 'slug:github' },
  { key: 'fetch', name: 'Fetch', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-fetch'], description: 'Fetch web pages and convert them for models.', logo: 'slug:fetch' },
  { key: 'puppeteer', name: 'Puppeteer', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-puppeteer'], description: 'Browser automation: navigate, click, screenshot.', logo: 'slug:puppeteer' },
  { key: 'playwright', name: 'Playwright', transport: 'stdio', command: 'npx', args: ['-y', '@playwright/mcp'], description: 'Accessible browser automation with Playwright.', logo: 'slug:playwright' },
  { key: 'sqlite', name: 'SQLite', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-sqlite', './data.db'], description: 'Query and inspect SQLite databases.', logo: 'slug:sqlite' },
  { key: 'postgres', name: 'Postgres', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-postgres', 'postgresql://localhost/db'], description: 'Read-only SQL access to Postgres.', logo: 'slug:postgresql' },
  { key: 'slack', name: 'Slack', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-slack'], description: 'Channels, messages and threads.', logo: 'slug:slack' },
  { key: 'notion', name: 'Notion', transport: 'stdio', command: 'npx', args: ['-y', '@notionhq/notion-mcp-server'], description: 'Search and edit Notion pages.', logo: 'slug:notion' },
  { key: 'time', name: 'Time', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-time'], description: 'Timezone-aware time and conversions.', logo: 'slug:clock' },
];

/**
 * Presets that can actually run on this operating system. A preset without a
 * platform list works everywhere; a preset with one only appears where its
 * launcher exists, so nobody is offered a macOS binary on Windows.
 */
export function mcpPresetsFor(platform: string): McpPreset[] {
  return MCP_PRESETS.filter((preset) => !preset.platforms || preset.platforms.includes(platform));
}

/** Presets whose host app is installed locally would be ideal, but we cannot
 * probe every app, so the featured list is simply the ones most people want. */
export const FEATURED_MCP_KEYS = ['roblox-studio', 'roblox-studio-mac', 'roblox-studio-bridge', 'figma-desktop', 'figma-api', 'figma-remote'];
