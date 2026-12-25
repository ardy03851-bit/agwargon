import fsp from 'node:fs/promises';
import path from 'node:path';
import { defineTool, ensureDir, pathExists } from './types';

const S = (props: Record<string, any>, required: string[] = []) => ({
  type: 'object' as const, properties: props, required, additionalProperties: false,
});
const pStr = (description: string, extra: Record<string, any> = {}) => ({ type: 'string', description, ...extra });
const pBool = (description: string) => ({ type: 'boolean', description });

const DIR = '.agwargon';

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try { return JSON.parse(await fsp.readFile(file, 'utf8')) as T; } catch { return fallback; }
}
async function writeJson(file: string, data: unknown) {
  await ensureDir(path.dirname(file));
  await fsp.writeFile(file, JSON.stringify(data, null, 2), 'utf8');
}

interface MemoryEntry { key: string; value: string; tags: string[]; updatedAt: string }
interface Todo { id: string; title: string; status: 'pending' | 'doing' | 'done'; createdAt: string; doneAt?: string }

export const agentTools = [
  defineTool({
    name: 'agent_memory_set', category: 'Agent', risk: 'write', core: true,
    description: 'Store a durable note in project memory so it survives across turns and sessions. Use for decisions, facts, credentials-free context and user preferences.',
    params: S({ key: pStr('Short unique key'), value: pStr('What to remember'), tags: { type: 'array', items: { type: 'string' } } }, ['key', 'value']),
    async run(a, ctx) {
      const file = path.join(ctx.workspace, DIR, 'memory.json');
      const store = await readJson<{ entries: MemoryEntry[] }>(file, { entries: [] });
      const key = String(a.key).trim();
      const existing = store.entries.find((e) => e.key === key);
      const entry: MemoryEntry = { key, value: String(a.value), tags: (a.tags as string[]) || [], updatedAt: new Date().toISOString() };
      if (existing) Object.assign(existing, entry);
      else store.entries.push(entry);
      await writeJson(file, store);
      return { saved: key, total: store.entries.length };
    },
  }),
  defineTool({
    name: 'agent_memory_get', category: 'Agent', risk: 'safe', core: true,
    description: 'Read one memory entry by key, or search all entries when a query is given.',
    params: S({ key: pStr('Exact key'), query: pStr('Substring to search keys, values and tags') }),
    async run(a, ctx) {
      const store = await readJson<{ entries: MemoryEntry[] }>(path.join(ctx.workspace, DIR, 'memory.json'), { entries: [] });
      if (a.key) {
        const entry = store.entries.find((e) => e.key === String(a.key));
        return entry ? { found: true, entry } : { found: false, key: a.key };
      }
      const q = String(a.query || '').toLowerCase();
      const matches = store.entries.filter((e) => !q || e.key.toLowerCase().includes(q) || e.value.toLowerCase().includes(q) || e.tags.some((t) => t.toLowerCase().includes(q)));
      return { count: matches.length, entries: matches.slice(0, 100) };
    },
  }),
  defineTool({
    name: 'agent_memory_list', category: 'Agent', risk: 'safe',
    description: 'List all keys stored in project memory with a short preview.',
    params: S({}),
    async run(a, ctx) {
      const store = await readJson<{ entries: MemoryEntry[] }>(path.join(ctx.workspace, DIR, 'memory.json'), { entries: [] });
      return {
        count: store.entries.length,
        entries: store.entries.map((e) => ({ key: e.key, preview: e.value.slice(0, 160), tags: e.tags, updatedAt: e.updatedAt })),
      };
    },
  }),
  defineTool({
    name: 'agent_memory_delete', category: 'Agent', risk: 'write',
    description: 'Delete a memory entry by key.',
    params: S({ key: pStr('Key to remove') }, ['key']),
    async run(a, ctx) {
      const file = path.join(ctx.workspace, DIR, 'memory.json');
      const store = await readJson<{ entries: MemoryEntry[] }>(file, { entries: [] });
      const before = store.entries.length;
      store.entries = store.entries.filter((e) => e.key !== String(a.key));
      await writeJson(file, store);
      return { removed: before - store.entries.length, key: a.key };
    },
  }),
  defineTool({
    name: 'agent_todo_add', category: 'Agent', risk: 'write', core: true,
    description: 'Add a task to the project todo list. Use this to track multi-step work and show progress.',
    params: S({ title: pStr('Task description'), status: pStr('pending | doing. Default pending') }, ['title']),
    async run(a, ctx) {
      const file = path.join(ctx.workspace, DIR, 'todos.json');
      const store = await readJson<{ items: Todo[] }>(file, { items: [] });
      const todo: Todo = {
        id: `t${store.items.length + 1}_${Date.now().toString(36).slice(-4)}`,
        title: String(a.title), status: a.status === 'doing' ? 'doing' : 'pending', createdAt: new Date().toISOString(),
      };
      store.items.push(todo);
      await writeJson(file, store);
      return { added: todo, total: store.items.length };
    },
  }),
  defineTool({
    name: 'agent_todo_list', category: 'Agent', risk: 'safe', core: true,
    description: 'List project tasks grouped by status, with counts.',
    params: S({ status: pStr('Filter: pending | doing | done') }),
    async run(a, ctx) {
      const store = await readJson<{ items: Todo[] }>(path.join(ctx.workspace, DIR, 'todos.json'), { items: [] });
      const items = a.status ? store.items.filter((t) => t.status === a.status) : store.items;
      return {
        counts: {
          pending: store.items.filter((t) => t.status === 'pending').length,
          doing: store.items.filter((t) => t.status === 'doing').length,
          done: store.items.filter((t) => t.status === 'done').length,
        },
        items,
      };
    },
  }),
  defineTool({
    name: 'agent_todo_update', category: 'Agent', risk: 'write',
    description: 'Update a task status by id, or complete the task whose title matches.',
    params: S({ id: pStr('Task id'), title: pStr('Match by title instead of id'), status: pStr('pending | doing | done') }, ['status']),
    async run(a, ctx) {
      const file = path.join(ctx.workspace, DIR, 'todos.json');
      const store = await readJson<{ items: Todo[] }>(file, { items: [] });
      const status = String(a.status);
      if (!['pending', 'doing', 'done'].includes(status)) throw new Error('status must be pending, doing or done');
      const target = a.id ? store.items.find((t) => t.id === a.id) : store.items.find((t) => t.title.toLowerCase().includes(String(a.title || '').toLowerCase()));
      if (!target) throw new Error('Task not found');
      target.status = status as Todo['status'];
      if (status === 'done') target.doneAt = new Date().toISOString();
      await writeJson(file, store);
      return { updated: target };
    },
  }),
  defineTool({
    name: 'agent_todo_clear', category: 'Agent', risk: 'write',
    description: 'Remove completed tasks, or clear the whole list.',
    params: S({ all: pBool('Clear everything, not just completed tasks') }),
    async run(a, ctx) {
      const file = path.join(ctx.workspace, DIR, 'todos.json');
      const store = await readJson<{ items: Todo[] }>(file, { items: [] });
      const before = store.items.length;
      store.items = a.all ? [] : store.items.filter((t) => t.status !== 'done');
      await writeJson(file, store);
      return { removed: before - store.items.length, remaining: store.items.length };
    },
  }),
  defineTool({
    name: 'agent_scratchpad_write', category: 'Agent', risk: 'write',
    description: 'Write long-form working notes to a scratchpad file for later reference.',
    params: S({ content: pStr('Notes to save'), name: pStr('Scratch file name, default notes.md'), append: pBool('Append instead of replacing') }, ['content']),
    async run(a, ctx) {
      const name = String(a.name || 'notes.md').replace(/[^a-z0-9._-]/gi, '-');
      const file = path.join(ctx.workspace, DIR, 'scratch', name);
      await ensureDir(path.dirname(file));
      if (a.append) await fsp.appendFile(file, `\n\n${String(a.content)}`, 'utf8');
      else await fsp.writeFile(file, String(a.content), 'utf8');
      const st = await fsp.stat(file);
      return { path: file, bytes: st.size, appended: Boolean(a.append) };
    },
  }),
  defineTool({
    name: 'agent_scratchpad_read', category: 'Agent', risk: 'safe',
    description: 'Read back working notes from the scratchpad.',
    params: S({ name: pStr('Scratch file name, default notes.md') }),
    async run(a, ctx) {
      const file = path.join(ctx.workspace, DIR, 'scratch', String(a.name || 'notes.md').replace(/[^a-z0-9._-]/gi, '-'));
      if (!await pathExists(file)) return { exists: false, path: file };
      const text = await fsp.readFile(file, 'utf8');
      return { exists: true, path: file, characters: text.length, text: text.slice(0, 30000) };
    },
  }),
  defineTool({
    name: 'agent_plan', category: 'Agent', risk: 'write', core: true,
    description: 'Record or read the current step-by-step plan. Writing a plan replaces the previous one and shows it in the UI.',
    params: S({ steps: { type: 'array', description: 'Array of step strings or {step, status}', items: {} }, read: pBool('Read the current plan instead of writing') }),
    async run(a, ctx) {
      const file = path.join(ctx.workspace, DIR, 'plan.json');
      if (a.read) {
        const plan = await readJson<{ steps: any[]; updatedAt?: string }>(file, { steps: [] });
        return { plan };
      }
      if (!Array.isArray(a.steps)) throw new Error('steps must be an array');
      const steps = a.steps.map((s: any, i: number) => typeof s === 'string'
        ? { n: i + 1, step: s, status: 'pending' }
        : { n: i + 1, step: String(s.step || s.title || ''), status: s.status || 'pending' });
      const plan = { steps, updatedAt: new Date().toISOString() };
      await writeJson(file, plan);
      return { saved: steps.length, plan };
    },
  }),
  defineTool({
    name: 'mcp_server_list', category: 'MCP', risk: 'safe', core: true,
    description: 'List every MCP server configured in AGwargon with its connection status and the tools it exposes. Use this first for any MCP request, then mcp_server_connect or mcp_server_add.',
    params: S({}),
    async run(a, ctx) {
      if (!ctx.mcp) throw new Error('MCP management is only available in the desktop app.');
      const servers = ctx.mcp.list();
      return {
        count: servers.length,
        connected: servers.filter((server) => server.status === 'ready').length,
        servers,
      };
    },
  }),
  defineTool({
    name: 'mcp_server_add', category: 'MCP', risk: 'danger',
    description: 'Add an MCP server to AGwargon and connect it. Use a stdio command such as npx with args, or an HTTP URL. Returns the server and every tool it exposes. Ask the user for the command or URL if they did not provide one.',
    params: S({
      name: pStr('Short display name, e.g. filesystem or github'),
      transport: pStr('stdio or http. Default stdio when command is set, otherwise http'),
      command: pStr('Executable for a stdio server, e.g. npx, node, uvx'),
      args: { type: 'array', items: { type: 'string' }, description: 'Command arguments for a stdio server' },
      url: pStr('HTTP endpoint for a streamable HTTP MCP server'),
      headers: { type: 'object', description: 'HTTP headers, for example Authorization', additionalProperties: { type: 'string' } },
      env: { type: 'object', description: 'Environment variables for a stdio server', additionalProperties: { type: 'string' } },
      autoStart: pBool('Connect automatically next time AGwargon starts'),
      description: pStr('Optional note about what this server provides'),
      connect: pBool('Connect immediately. Default true'),
    }, ['name']),
    async run(a, ctx) {
      if (!ctx.mcp) throw new Error('MCP management is only available in the desktop app.');
      return ctx.mcp.add(a);
    },
  }),
  defineTool({
    name: 'mcp_server_connect', category: 'MCP', risk: 'danger',
    description: 'Connect a configured MCP server by id or name and return the tools it exposes. This also refreshes the MCP tools available to you on the next step.',
    params: S({ server: pStr('Server id or exact name from mcp_server_list') }, ['server']),
    async run(a, ctx) {
      if (!ctx.mcp) throw new Error('MCP management is only available in the desktop app.');
      return ctx.mcp.connect(String(a.server));
    },
  }),
  defineTool({
    name: 'mcp_server_disconnect', category: 'MCP', risk: 'write',
    description: 'Disconnect a running MCP server by id or name. Its configuration is kept so it can reconnect later.',
    params: S({ server: pStr('Server id or exact name from mcp_server_list') }, ['server']),
    async run(a, ctx) {
      if (!ctx.mcp) throw new Error('MCP management is only available in the desktop app.');
      return ctx.mcp.disconnect(String(a.server));
    },
  }),
  defineTool({
    name: 'agent_self_check', category: 'Agent', risk: 'safe',
    description: 'List the agent capabilities available right now: workspace path, enabled permissions and tool count by category.',
    params: S({}),
    async run(a, ctx) {
      const { allTools } = await import('./index');
      const byCategory: Record<string, number> = {};
      for (const t of allTools()) byCategory[t.category] = (byCategory[t.category] || 0) + 1;
      return {
        workspace: ctx.workspace,
        allowShell: ctx.allowShell,
        allowNetwork: ctx.allowNetwork,
        platform: process.platform,
        tools: allTools().length,
        byCategory,
      };
    },
  }),
];
