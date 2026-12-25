import type { ToolRisk } from '../../../shared/types';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';

export interface ToolMcpServerView {
  id: string;
  name: string;
  transport: 'stdio' | 'http';
  enabled: boolean;
  status: string;
  error?: string;
  command?: string;
  url?: string;
  autoStart?: boolean;
  tools: { name: string; description?: string }[];
}

export interface ToolMcpApi {
  list: () => ToolMcpServerView[];
  add: (input: Record<string, any>) => Promise<{ server: ToolMcpServerView; connected: boolean; error?: string }>;
  connect: (ref: string) => Promise<ToolMcpServerView>;
  disconnect: (ref: string) => Promise<ToolMcpServerView>;
}

export interface ToolCtx {
  workspace: string;
  allowShell: boolean;
  allowNetwork: boolean;
  /** Workspace-relative by default; absolute paths pass through. */
  resolvePath: (p: string) => string;
  log: (message: string) => void;
  /** Present in the desktop app; lets the agent manage MCP servers directly. */
  mcp?: ToolMcpApi;
}

export interface ToolDef {
  name: string;
  description: string;
  category: string;
  risk: ToolRisk;
  /** True for tools that should always be visible to the model. */
  core?: boolean;
  params: {
    type: 'object';
    properties: Record<string, any>;
    required?: string[];
    additionalProperties?: boolean;
  };
  run: (args: any, ctx: ToolCtx) => Promise<unknown>;
}

export function defineTool(def: ToolDef): ToolDef {
  return def;
}

/* --------------------------------- helpers -------------------------------- */

export function ok(data: unknown): { ok: true; data: unknown } {
  return { ok: true, data };
}

export function fail(message: string): never {
  throw new Error(message);
}

export function resolvePath(p: string, workspace: string): string {
  if (!p) return workspace;
  let out = p.trim();
  if (out === '~') out = os.homedir();
  else if (out.startsWith('~/') || out.startsWith('~\\')) out = path.join(os.homedir(), out.slice(2));
  if (!path.isAbsolute(out)) out = path.join(workspace, out);
  return path.normalize(out);
}

/** Resolve Windows system tools directly so a stripped-down PATH cannot make
 * PowerShell look missing. */
export function windowsPowerShell(): string {
  const root = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
  const full = path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return fs.existsSync(full) ? full : 'powershell.exe';
}

export function windowsSystemExe(name: string): string {
  const root = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
  const full = path.join(root, 'System32', name);
  return fs.existsSync(full) ? full : name;
}

export function humanBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}

export function clampText(text: string, max = 24000): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n\n…[truncated ${text.length - max} characters]`;
}

export async function ensureDir(dir: string) {
  await fsp.mkdir(dir, { recursive: true });
}

export async function pathExists(p: string) {
  try { await fsp.access(p); return true; } catch { return false; }
}

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number;
  /** True when the executable or working directory could not be started. */
  spawnError?: boolean;
}

export function runProcess(
  command: string,
  args: string[],
  opts: { cwd?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv; shell?: boolean; input?: string; maxOutput?: number } = {},
): Promise<RunResult> {
  const { cwd, timeoutMs = 120000, env, shell = false, input, maxOutput = 60000 } = opts;
  return new Promise((resolve) => {
    const started = Date.now();
    if (cwd) {
      try {
        if (!fs.statSync(cwd).isDirectory()) throw new Error('not a directory');
      } catch {
        resolve({
          code: -1, stdout: '', stderr: `Working directory does not exist or is not a directory: ${cwd}`,
          timedOut: false, durationMs: 0, spawnError: true,
        });
        return;
      }
    }
    let child;
    try {
      child = spawn(command, args, {
        cwd, env: { ...process.env, ...env }, shell,
        windowsHide: true,
      });
    } catch (err: any) {
      resolve({
        code: -1, stdout: '', stderr: `Could not start "${command}": ${String(err?.message || err)}`,
        timedOut: false, durationMs: 0, spawnError: true,
      });
      return;
    }
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
    }, timeoutMs);
    child.stdout?.on('data', (d) => {
      if (stdout.length < maxOutput) stdout += d.toString();
    });
    child.stderr?.on('data', (d) => {
      if (stderr.length < maxOutput) stderr += d.toString();
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({
        code: -1, stdout, stderr: `Could not start "${command}": ${String(err?.message || err)}`,
        timedOut, durationMs: Date.now() - started, spawnError: true,
      });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut, durationMs: Date.now() - started });
    });
    if (input !== undefined) {
      child.stdin?.write(input);
      child.stdin?.end();
    }
  });
}

export function walkSync(root: string, maxFiles = 4000, ignore = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'target', '__pycache__', '.venv', 'venv'])): string[] {
  const out: string[] = [];
  const stack = [root];
  while (stack.length && out.length < maxFiles) {
    const dir = stack.pop()!;
    let entries: fs.Dirent[] = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (out.length >= maxFiles) break;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (ignore.has(e.name)) continue;
        stack.push(full);
      } else {
        out.push(full);
      }
    }
  }
  return out;
}

export function globToRegExp(glob: string): RegExp {
  let out = '^';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') { out += '.*'; i++; if (glob[i + 1] === '/') i++; }
      else out += '[^/\\\\]*';
    } else if (c === '?') out += '.';
    else if ('\\^$.|+()[]{}'.includes(c)) out += `\\${c}`;
    else out += c;
  }
  return new RegExp(out + '$', 'i');
}

export function textOf(result: unknown): string {
  if (typeof result === 'string') return result;
  return JSON.stringify(result, null, 2);
}
