import { spawn, ChildProcessWithoutNullStreams } from 'node:child_process';
import type { McpServerConfig } from '../../shared/types';
import { secrets } from './secrets';
import { resolveStudioLaunch } from './roblox';

/**
 * Minimal, dependency-free MCP client.
 * Supports stdio servers (spawned locally) and streamable-HTTP / SSE servers.
 * Implements the 2024-11-05 JSON-RPC handshake, tools/list and tools/call.
 */

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id?: number | string;
  result?: any;
  error?: { code: number; message: string; data?: unknown };
  method?: string;
  params?: any;
}

export interface McpTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface McpConnection {
  config: McpServerConfig;
  status: 'idle' | 'connecting' | 'ready' | 'error';
  error?: string;
  tools: McpTool[];
  proc?: ChildProcessWithoutNullStreams;
  sessionId?: string;
  pending: Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>;
  nextId: number;
  buffer: string;
}

type StatusListener = (serverId: string, status: string, error?: string, tools?: McpTool[]) => void;

function expandSecret(value: string): string {
  if (value.startsWith('vault:')) return secrets.get(value.slice(6));
  return value;
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function mcpToolName(serverName: string, tool: string): string {
  const clean = `${serverName}_${tool}`.replace(/[^a-zA-Z0-9_]/g, '_').replace(/_+/g, '_').slice(0, 64);
  return `mcp_${clean}`;
}

/** Pull Studio instance ids out of a list_roblox_studios result, whatever its shape. */
function extractStudioIds(text: string): string[] {
  const ids = new Set<string>();
  const collect = (value: any, depth = 0) => {
    if (!value || depth > 6) return;
    if (Array.isArray(value)) { for (const item of value) collect(item, depth + 1); return; }
    if (typeof value !== 'object') return;
    for (const [key, raw] of Object.entries(value)) {
      if ((key === 'studio_id' || key === 'studioId') && typeof raw === 'string' && raw) ids.add(raw);
      else collect(raw, depth + 1);
    }
  };
  try { collect(JSON.parse(text)); } catch { /* fall through to the regex */ }
  if (!ids.size) {
    for (const match of text.matchAll(/"(?:studio_id|studioId)"\s*:\s*"([^"]+)"/g)) ids.add(match[1]);
  }
  return [...ids];
}

export class McpService {
  private conns = new Map<string, McpConnection>();
  private listener: StatusListener | null = null;
  /** Studio ids per connection, so a burst of tool calls lists studios once. */
  private studioCache = new Map<string, { ids: string[]; at: number }>();

  onStatus(fn: StatusListener) {
    this.listener = fn;
  }

  private emit(id: string, status: string, error?: string, tools?: McpTool[]) {
    this.listener?.(id, status, error, tools);
  }

  get(id: string): McpConnection | undefined {
    return this.conns.get(id);
  }

  listConnections(): { id: string; status: string; tools: McpTool[]; error?: string }[] {
    return [...this.conns.values()].map((c) => ({ id: c.config.id, status: c.status, tools: c.tools, error: c.error }));
  }

  async connect(config: McpServerConfig): Promise<McpTool[]> {
    await this.disconnect(config.id).catch(() => {});
    const conn: McpConnection = {
      config, status: 'connecting', tools: [], pending: new Map(), nextId: 1, buffer: '',
    };
    this.conns.set(config.id, conn);
    this.emit(config.id, 'connecting');
    try {
      if (config.transport === 'stdio') await this.connectStdio(conn);
      else await this.connectHttp(conn);
      await this.request(conn, 'initialize', {
        protocolVersion: '2024-11-05',
        capabilities: { roots: { listChanged: false }, sampling: {} },
        clientInfo: { name: 'AGwargon', version: '1.0.0' },
      });
      await this.notify(conn, 'notifications/initialized', {});
      const tools = await this.request(conn, 'tools/list', {});
      conn.tools = (tools?.tools ?? []).map((t: any) => ({
        name: t.name, description: t.description, inputSchema: t.inputSchema,
      }));
      conn.status = 'ready';
      this.emit(config.id, 'ready', undefined, conn.tools);
      return conn.tools;
    } catch (err: any) {
      conn.status = 'error';
      conn.error = secrets.redact(String(err?.message || err));
      this.emit(config.id, 'error', conn.error);
      await this.disconnect(config.id).catch(() => {});
      throw new Error(conn.error);
    }
  }

  private connectStdio(conn: McpConnection): Promise<void> {
    return new Promise((resolve, reject) => {
      const cfg = conn.config;
      if (!cfg.command) return reject(new Error('No command configured for stdio server'));
      let proc: ChildProcessWithoutNullStreams;
      // Roblox's mcp.bat is unreliable; talk to StudioMCP.exe when it is there.
      const direct = cfg.command ? resolveStudioLaunch(cfg.command, cfg.args ?? [], process.env, process.platform) : null;
      try {
        proc = spawn(direct?.command ?? cfg.command, direct?.args ?? cfg.args ?? [], {
          env: {
            ...process.env,
            ...Object.fromEntries(Object.entries(cfg.env ?? {}).map(([k, v]) => [k, expandSecret(v)])),
          },
          shell: process.platform === 'win32',
          windowsHide: true,
        });
      } catch (err: any) {
        return reject(err);
      }
      conn.proc = proc;
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) { settled = true; reject(new Error('Timed out starting MCP server (20s). Check the command and Node availability.')); }
      }, 20000);

      proc.on('error', (err) => {
        if (!settled) { settled = true; clearTimeout(timer); reject(err); }
      });
      proc.on('spawn', () => {
        if (!settled) { settled = true; clearTimeout(timer); resolve(); }
      });
      proc.stderr.on('data', (chunk) => {
        const text = chunk.toString();
        if (process.env.AGWARGON_DEBUG) console.error('[mcp stderr]', text.trim());
      });
      proc.stdout.on('data', (chunk) => this.handleStdioData(conn, chunk.toString()));
      proc.on('exit', (code) => {
        conn.status = code === 0 ? 'idle' : 'error';
        conn.error = code === 0 ? undefined : `MCP process exited with code ${code}`;
        for (const [, p] of conn.pending) {
          clearTimeout(p.timer);
          p.reject(new Error('MCP server exited'));
        }
        conn.pending.clear();
        this.emit(conn.config.id, conn.status, conn.error);
      });
    });
  }

  private handleStdioData(conn: McpConnection, chunk: string) {
    conn.buffer += chunk;
    let idx: number;
    while ((idx = conn.buffer.indexOf('\n')) >= 0) {
      const line = conn.buffer.slice(0, idx).trim();
      conn.buffer = conn.buffer.slice(idx + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line) as JsonRpcResponse;
        this.handleMessage(conn, msg);
      } catch {
        // Non-JSON log line from the server; ignore.
      }
    }
  }

  private handleMessage(conn: McpConnection, msg: JsonRpcResponse) {
    if (msg.id !== undefined && conn.pending.has(Number(msg.id))) {
      const p = conn.pending.get(Number(msg.id))!;
      clearTimeout(p.timer);
      conn.pending.delete(Number(msg.id));
      if (msg.error) p.reject(new Error(msg.error.message));
      else p.resolve(msg.result);
    }
  }

  private async connectHttp(conn: McpConnection) {
    if (!conn.config.url) throw new Error('No URL configured for HTTP server');
    conn.status = 'connecting';
  }

  private post(conn: McpConnection, payload: any): Promise<Response> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...Object.fromEntries(Object.entries(conn.config.headers ?? {}).map(([k, v]) => [k, expandSecret(v)])),
    };
    if (conn.sessionId) headers['Mcp-Session-Id'] = conn.sessionId;
    return fetch(conn.config.url!, {
      method: 'POST', headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(30000),
    });
  }

  private async parseHttpResponse(res: Response): Promise<any> {
    const session = res.headers.get('mcp-session-id');
    if (session) (this as any)._lastSession = session;
    const type = res.headers.get('content-type') || '';
    const text = await res.text();
    if (!res.ok) throw new Error(`MCP HTTP ${res.status}: ${text.slice(0, 200)}`);
    if (type.includes('text/event-stream')) {
      const lines = text.split('\n');
      for (const line of lines) {
        if (line.startsWith('data:')) {
          const data = line.slice(5).trim();
          if (!data) continue;
          try {
            const parsed = JSON.parse(data);
            if (parsed.result !== undefined || parsed.error) return parsed;
          } catch { /* continue */ }
        }
      }
      return null;
    }
    if (!text.trim()) return null;
    try { return JSON.parse(text); } catch { return null; }
  }

  private async request(conn: McpConnection, method: string, params: any): Promise<any> {
    const id = conn.nextId++;
    if (conn.config.transport === 'http') {
      const res = await this.post(conn, { jsonrpc: '2.0', id, method, params });
      const session = res.headers.get('mcp-session-id');
      if (session) conn.sessionId = session;
      const msg = await this.parseHttpResponse(res);
      if (msg?.error) throw new Error(msg.error.message || 'MCP error');
      return msg?.result ?? msg;
    }
    const proc = conn.proc;
    if (!proc || proc.killed) throw new Error('MCP server is not running');
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        conn.pending.delete(id);
        reject(new Error(`MCP request timed out: ${method}`));
      }, 45000);
      conn.pending.set(id, { resolve, reject, timer });
      proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  private async notify(conn: McpConnection, method: string, params: any) {
    if (conn.config.transport === 'http') {
      await this.post(conn, { jsonrpc: '2.0', method, params }).catch(() => {});
      return;
    }
    conn.proc?.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  /**
   * Studio tools address a specific Studio instance through `studio_id`.
   * A model that omits it, or reuses an id from a previous session, gets an
   * error from Studio and nothing happens in the place. Resolve the live id and
   * put it in the call instead of letting that failure through.
   */
  private async withStudioId(conn: McpConnection, toolName: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (toolName === 'list_roblox_studios') return args;
    // Only Roblox Studio exposes this discovery tool; anything else with a
    // `studio_id` property is left exactly as the model sent it.
    if (!conn.tools.some((t) => t.name === 'list_roblox_studios')) return args;
    const tool = conn.tools.find((t) => t.name === toolName);
    const properties = (tool?.inputSchema as any)?.properties ?? {};
    const key = 'studio_id' in properties ? 'studio_id' : 'studioId' in properties ? 'studioId' : null;
    if (!key) return args;
    const supplied = typeof args[key] === 'string' ? String(args[key]) : '';
    let ids = await this.liveStudioIds(conn);
    if (supplied && ids.includes(supplied)) return args;
    // The supplied id is unknown or absent: refresh once before overriding it.
    if (supplied || !ids.length) ids = await this.liveStudioIds(conn, true);
    if (!ids.length) {
      throw new Error('Roblox Studio is not reachable. Open a place in Studio with "Enable Studio as MCP server" turned on, then try again.');
    }
    return { ...args, [key]: ids[0] };
  }

  private async liveStudioIds(conn: McpConnection, force = false): Promise<string[]> {
    const cached = this.studioCache.get(conn.config.id);
    if (!force && cached && Date.now() - cached.at < 10_000) return cached.ids;
    try {
      const result = await this.request(conn, 'tools/call', { name: 'list_roblox_studios', arguments: {} });
      const text = (result?.content ?? []).filter((i: any) => i.type === 'text').map((i: any) => i.text).join('\n');
      const ids = extractStudioIds(text);
      this.studioCache.set(conn.config.id, { ids, at: Date.now() });
      return ids;
    } catch {
      return cached?.ids ?? [];
    }
  }

  async callTool(serverId: string, toolName: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
    const conn = this.conns.get(serverId);
    if (!conn || conn.status !== 'ready') throw new Error('MCP server is not connected');
    const finalArgs = await this.withStudioId(conn, toolName, args);
    const result = await this.request(conn, 'tools/call', { name: toolName, arguments: finalArgs });
    const parts: string[] = [];
    for (const item of result?.content ?? []) {
      if (item.type === 'text') parts.push(item.text);
      else if (item.type === 'image') parts.push(`[image ${item.mimeType || 'binary'}, ${String(item.data || '').length} b64 chars]`);
      else if (item.type === 'resource') parts.push(`[resource ${item.resource?.uri || ''}]`);
      else parts.push(JSON.stringify(item));
    }
    return { text: parts.join('\n') || JSON.stringify(result, null, 2), isError: Boolean(result?.isError) };
  }

  async disconnect(id: string) {
    this.studioCache.delete(id);
    const conn = this.conns.get(id);
    if (!conn) return;
    for (const [, p] of conn.pending) { clearTimeout(p.timer); p.reject(new Error('Disconnected')); }
    conn.pending.clear();
    if (conn.proc && !conn.proc.killed) {
      try { conn.proc.kill(); } catch { /* ignore */ }
    }
    this.conns.delete(id);
    this.emit(id, 'idle');
  }

  async disconnectAll() {
    await Promise.all([...this.conns.keys()].map((id) => this.disconnect(id)));
  }
}

let mcp: McpService | null = null;
export function mcpService(): McpService {
  if (!mcp) mcp = new McpService();
  return mcp;
}
