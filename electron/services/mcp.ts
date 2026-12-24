import { spawn, ChildProcessWithoutNullStreams } from 'node:child_process';
import type { McpServerConfig } from '../../shared/types';
import { secrets } from './secrets';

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

export class McpService {
  private conns = new Map<string, McpConnection>();
  private listener: StatusListener | null = null;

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
      try {
        proc = spawn(cfg.command, cfg.args ?? [], {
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

  async callTool(serverId: string, toolName: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
    const conn = this.conns.get(serverId);
    if (!conn || conn.status !== 'ready') throw new Error('MCP server is not connected');
    const result = await this.request(conn, 'tools/call', { name: toolName, arguments: args });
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
