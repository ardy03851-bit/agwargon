import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/* The MCP service pulls in the Electron-backed secret vault, so stub it. */
vi.mock('electron', () => ({
  app: { getPath: () => process.env.AGWARGON_TEST_DIR || tmpdir() },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (v: string) => Buffer.from(v),
    decryptString: (b: Buffer) => b.toString(),
  },
}));

import { McpService } from '../electron/services/mcp';

const fixture = join(__dirname, 'fixtures', 'mock-studio-mcp.mjs');
let scratch: string;
let service: McpService;

const config = () => ({
  id: 'studio',
  name: 'Roblox Studio',
  transport: 'stdio' as const,
  command: process.execPath,
  args: [fixture],
  enabled: true,
  autoStart: false,
  createdAt: Date.now(),
});

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), 'agwargon-studio-'));
  process.env.AGWARGON_TEST_DIR = scratch;
  service = new McpService();
  await service.connect(config());
});

afterAll(async () => {
  await service.disconnectAll();
  rmSync(scratch, { recursive: true, force: true });
});

describe('Roblox Studio tool calls', () => {
  it('discovers the Studio tool set', () => {
    const tools = service.get('studio')?.tools.map((t) => t.name) ?? [];
    expect(tools).toContain('execute_luau');
    expect(tools).toContain('list_roblox_studios');
  });

  it('fills in the studio_id when the model omits it', async () => {
    const result = await service.callTool('studio', 'execute_luau', { code: 'print("hi")' });
    expect(result.isError).toBe(false);
    expect(result.text).toContain('Luau ran in studio-abc123');
  });

  it('repairs a studio_id that points at no live studio', async () => {
    const result = await service.callTool('studio', 'execute_luau', { studio_id: 'studio-stale', code: 'print(2)' });
    expect(result.isError).toBe(false);
    expect(result.text).toContain('Luau ran in studio-abc123');
  });

  it('leaves non-Studio servers alone even when they take a studio_id', async () => {
    const other = new McpService();
    await other.connect({ ...config(), id: 'other', env: { MOCK_STUDIO_NO_LIST: '1' } });
    const result = await other.callTool('other', 'execute_luau', { code: 'print(3)' });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('Unknown studio_id');
    await other.disconnectAll();
  });

  it('leaves tools without a studio_id untouched', async () => {
    const result = await service.callTool('studio', 'list_roblox_studios', {});
    expect(result.isError).toBe(false);
    expect(result.text).toContain('studio-abc123');
  });
});
