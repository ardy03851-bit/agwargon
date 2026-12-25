import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { runProcess } from '../electron/services/tools/types';
import { agentTools } from '../electron/services/tools/agent';
import { executeTool } from '../electron/services/tools';

const scratch = mkdtempSync(join(tmpdir(), 'agwargon-runtime-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe('process failure reporting', () => {
  it('identifies a missing working directory instead of blaming the executable', async () => {
    const missing = join(scratch, 'not-created');
    const result = await runProcess('node', ['--version'], { cwd: missing });
    expect(result.spawnError).toBe(true);
    expect(result.stderr).toContain('Working directory');
    expect(result.stderr).toContain(missing);
  });

  it('marks a process that never started as a failed tool', async () => {
    const missing = join(scratch, 'still-not-created');
    const result = await executeTool('code_run_shell', { command: 'echo hello', cwd: missing }, {
      workspace: scratch, allowShell: true, allowNetwork: true,
      resolvePath: (value: string) => value, log: () => {},
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('Working directory');
  });
});

describe('MCP agent tools', () => {
  const server = {
    id: 'mcp_files', name: 'filesystem', transport: 'stdio' as const, enabled: true,
    status: 'ready', tools: [{ name: 'read_file', description: 'Read a file' }],
  };
  const ctx: any = {
    workspace: scratch, allowShell: true, allowNetwork: true,
    resolvePath: (value: string) => value, log: () => {},
    mcp: {
      list: () => [server],
      add: async (input: Record<string, any>) => ({ server: { ...server, name: input.name }, connected: true }),
      connect: async () => server,
      disconnect: async () => ({ ...server, status: 'idle' }),
    },
  };

  it('lists configured servers and the tools they expose', async () => {
    const tool = agentTools.find((item) => item.name === 'mcp_server_list')!;
    const result: any = await tool.run({}, ctx);
    expect(result.count).toBe(1);
    expect(result.connected).toBe(1);
    expect(result.servers[0].tools[0].name).toBe('read_file');
  });

  it('adds and connects a server through the shared app service', async () => {
    const tool = agentTools.find((item) => item.name === 'mcp_server_add')!;
    const result: any = await tool.run({ name: 'github', command: 'npx', args: ['-y', 'server-github'] }, ctx);
    expect(result.connected).toBe(true);
    expect(result.server.name).toBe('github');
  });
});
