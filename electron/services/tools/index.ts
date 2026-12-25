import type { LlmToolSchema, ToolInfo, ToolRisk, ToolRunResult } from '../../../shared/types';
import type { ToolCtx, ToolDef } from './types';
import { clampText, textOf } from './types';
import { fsTools } from './fs';
import { codeTools } from './code';
import { archiveTools } from './archive';
import { docTools } from './docs';
import { webTools } from './web';
import { browserTools } from './browser';
import { systemTools } from './system';
import { mediaTools } from './media';
import { dataTools } from './data';
import { agentTools } from './agent';
import { searchTools } from './searchtool';
import { utilityTools } from './utility';

/* -------------------------------- registry -------------------------------- */

let registry: Map<string, ToolDef> | null = null;

function build(): Map<string, ToolDef> {
  const map = new Map<string, ToolDef>();
  const groups: ToolDef[][] = [
    fsTools, codeTools, archiveTools, docTools, webTools, browserTools,
    systemTools, mediaTools, dataTools, agentTools, searchTools, utilityTools,
  ];
  for (const group of groups) {
    for (const tool of group) {
      if (map.has(tool.name)) throw new Error(`Duplicate tool name: ${tool.name}`);
      map.set(tool.name, tool);
    }
  }
  return map;
}

export function allTools(): ToolDef[] {
  if (!registry) registry = build();
  return [...registry.values()];
}

export function getTool(name: string): ToolDef | undefined {
  if (!registry) registry = build();
  return registry.get(name);
}

export function toolInfos(): ToolInfo[] {
  return allTools().map((t) => ({
    name: t.name,
    description: t.description,
    category: t.category,
    risk: t.risk,
    core: t.core,
    parameters: t.params as Record<string, unknown>,
  }));
}

export function toolCategories(): { category: string; count: number; tools: string[] }[] {
  const map = new Map<string, string[]>();
  for (const t of allTools()) {
    if (!map.has(t.category)) map.set(t.category, []);
    map.get(t.category)!.push(t.name);
  }
  return [...map.entries()].map(([category, tools]) => ({ category, count: tools.length, tools })).sort((a, b) => a.category.localeCompare(b.category));
}

export function toolCount(): number {
  return allTools().length;
}

/* -------------------------------- schemas -------------------------------- */

export function openAiSchema(t: ToolDef): LlmToolSchema {
  return {
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.params,
    },
  };
}

/** Gateway tools let models reach the long tail without burning context. */
export const GATEWAY_TOOLS: ToolDef[] = [
  {
    name: 'tools_search',
    category: 'Agent',
    risk: 'safe',
    core: true,
    description: `Search the full AGwargon tool library (${toolCount()}+ tools) by keyword and get exact tool names with their parameters. Use this whenever you need a capability that is not already in your tool list, then call it with tools_invoke.`,
    params: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What you want to do, e.g. "create zip archive", "screenshot", "browser click", "pdf", "postgres"' },
        limit: { type: 'number', description: 'Max results, default 12' },
        category: { type: 'string', description: 'Optional category filter, e.g. Files, Code, Web, Browser, Documents, Media, Data, System, Archives, Search, Agent, Build, Desktop' },
      },
      required: ['query'],
    },
    async run(a) {
      const results = searchToolsLibrary(String(a.query || ''), Number(a.limit) || 12, a.category ? String(a.category) : undefined);
      return { count: results.length, tools: results };
    },
  },
  {
    name: 'tools_invoke',
    category: 'Agent',
    risk: 'write',
    core: true,
    description: 'Invoke any tool from the full AGwargon tool library by name, with an arguments object. Use tools_search first to discover the name and parameters.',
    params: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Exact tool name from tools_search' },
        arguments: { type: 'object', description: 'Arguments object matching the tool parameters' },
      },
      required: ['name'],
    },
    async run(a, ctx) {
      const name = String(a.name || '');
      if (!getTool(name)) {
        const similar = searchToolsLibrary(name.replace(/_/g, ' '), 5).map((t) => t.name);
        throw new Error(`Unknown tool "${name}". Did you mean: ${similar.join(', ') || 'none'}? Use tools_search to find the right name.`);
      }
      if (name === 'tools_invoke' || name === 'tools_search') throw new Error('Cannot nest the tool gateway');
      return executeTool(name, (a.arguments as Record<string, any>) || {}, ctx, { skipGateway: true });
    },
  },
];

function searchToolsLibrary(query: string, limit = 12, category?: string) {
  const terms = query.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2);
  const scored: { tool: ToolDef; score: number }[] = [];
  for (const tool of allTools()) {
    if (category && tool.category.toLowerCase() !== category.toLowerCase()) continue;
    const haystack = `${tool.name} ${tool.category} ${tool.description}`.toLowerCase();
    let score = 0;
    for (const term of terms) {
      if (tool.name.toLowerCase().includes(term)) score += 6;
      if (tool.category.toLowerCase().includes(term)) score += 3;
      if (haystack.includes(term)) score += 2;
    }
    if (query && haystack.includes(query.toLowerCase())) score += 8;
    if (score > 0) scored.push({ tool, score });
  }
  scored.sort((a, b) => b.score - a.score || a.tool.name.localeCompare(b.tool.name));
  return scored.slice(0, limit).map(({ tool }) => ({
    name: tool.name,
    category: tool.category,
    risk: tool.risk,
    description: tool.description,
    parameters: tool.params,
  }));
}

export interface SchemaOptions {
  disabled?: string[];
  enabled?: string[];
  exposeAll?: boolean;
  includeGateway?: boolean;
  extra?: LlmToolSchema[];
}

/**
 * Build the tool list for a model call.
 * Default: core tools + the two gateway tools. With exposeAll, every enabled tool.
 */
export function buildToolSchemas(opts: SchemaOptions = {}): LlmToolSchema[] {
  const disabled = new Set(opts.disabled || []);
  const enabled = new Set(opts.enabled || []);
  const schemas: LlmToolSchema[] = [];
  for (const tool of allTools()) {
    if (disabled.has(tool.name)) continue;
    const allowed = opts.exposeAll || tool.core || enabled.has(tool.name);
    if (!allowed) continue;
    schemas.push(openAiSchema(tool));
  }
  if (opts.includeGateway !== false && !opts.exposeAll) {
    for (const tool of GATEWAY_TOOLS) {
      if (!disabled.has(tool.name)) schemas.push(openAiSchema(tool));
    }
  }
  if (opts.extra?.length) schemas.push(...opts.extra);
  return schemas;
}

/* ------------------------------- execution -------------------------------- */

function coerceArgs(tool: ToolDef, args: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = { ...args };
  const props = tool.params.properties || {};
  for (const [key, schema] of Object.entries(props)) {
    const value = out[key];
    if (value === undefined || value === null) continue;
    const type = (schema as any)?.type;
    if (type === 'number' && typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
      out[key] = Number(value);
    } else if (type === 'boolean' && typeof value === 'string') {
      out[key] = value === 'true' || value === '1';
    } else if (type === 'array' && typeof value === 'string') {
      try { const parsed = JSON.parse(value); if (Array.isArray(parsed)) out[key] = parsed; } catch { /* leave */ }
    } else if (type === 'object' && typeof value === 'string') {
      try { const parsed = JSON.parse(value); if (parsed && typeof parsed === 'object') out[key] = parsed; } catch { /* leave */ }
    }
  }
  const required = tool.params.required || [];
  const missing = required.filter((key) => out[key] === undefined || out[key] === null || out[key] === '');
  if (missing.length) {
    throw new Error(`Missing required argument${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}`);
  }
  return out;
}

const MAX_RESULT_CHARS = 40000;

export async function executeTool(
  name: string,
  args: Record<string, any>,
  ctx: ToolCtx,
  opts: { skipGateway?: boolean; timeoutMs?: number } = {},
): Promise<ToolRunResult> {
  const started = Date.now();
  const gateway = !opts.skipGateway ? GATEWAY_TOOLS.find((g) => g.name === name) : undefined;
  const tool = gateway || getTool(name);
  if (!tool) {
    return { ok: false, name, error: `Unknown tool: ${name}. Use tools_search to find the right tool.`, durationMs: 0 };
  }
  if (tool.risk === 'danger' && !ctx.allowShell) {
    return { ok: false, name, error: 'Shell and destructive tools are disabled in Settings → Tools.', durationMs: 0, risk: tool.risk };
  }
  const timeout = opts.timeoutMs ?? 15 * 60 * 1000;
  try {
    const cleanArgs = coerceArgs(tool, args || {});
    const work = tool.run(cleanArgs, ctx);
    const result = await Promise.race([
      work,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`Tool "${name}" timed out after ${Math.round(timeout / 1000)}s`)), timeout)),
    ]);
    // A process that never started is a tool failure, not a successful empty
    // result. Surface the real reason instead of letting a model guess.
    if (result && typeof result === 'object' && (result as any).spawnError) {
      throw new Error(String((result as any).stderr || `Could not start the process for ${name}.`));
    }
    const text = textOf(result);
    return {
      ok: true,
      name,
      result: text.length > MAX_RESULT_CHARS ? clampText(text, MAX_RESULT_CHARS) : result,
      durationMs: Date.now() - started,
      risk: tool.risk,
    };
  } catch (err: any) {
    return {
      ok: false,
      name,
      error: String(err?.message || err).slice(0, 4000),
      durationMs: Date.now() - started,
      risk: tool.risk,
    };
  }
}

export function toolRisk(name: string): ToolRisk | undefined {
  return getTool(name)?.risk ?? GATEWAY_TOOLS.find((g) => g.name === name)?.risk;
}

export type { ToolCtx, ToolDef };
