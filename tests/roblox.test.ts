import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { resolveStudioLaunch } from '../electron/services/roblox';

const scratch = mkdtempSync(join(tmpdir(), 'agwargon-roblox-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function makeVersion(name: string, withExe: boolean, at: number) {
  const dir = join(scratch, 'Roblox', 'Versions', name);
  mkdirSync(dir, { recursive: true });
  if (withExe) writeFileSync(join(dir, 'StudioMCP.exe'), '');
  return dir;
}

const env = { LOCALAPPDATA: scratch } as NodeJS.ProcessEnv;
const batArgs = ['/c', '%LOCALAPPDATA%\\Roblox\\mcp.bat'];

describe('Studio launcher resolution', () => {
  it('prefers StudioMCP.exe over the generated batch file', () => {
    makeVersion('version-older', true, 1);
    const newer = makeVersion('version-newer', true, 2);
    const resolved = resolveStudioLaunch('cmd.exe', batArgs, env, 'win32', undefined, undefined, (p) =>
      p.includes('older') ? 1 : p.includes('newer') ? 2 : 0);
    expect(resolved?.command).toBe(join(newer, 'StudioMCP.exe'));
    expect(resolved?.args).toEqual([]);
  });

  it('ignores version folders without the binary', () => {
    const empty = join(scratch, 'Roblox', 'Versions');
    const resolved = resolveStudioLaunch('cmd.exe', batArgs, env, 'win32', (p) => p.includes('older'));
    expect(resolved?.command.endsWith('StudioMCP.exe')).toBe(true);
    expect(resolved?.command).not.toContain('empty');
  });

  it('falls back to the batch file when no Studio binary exists', () => {
    const bare = mkdtempSync(join(tmpdir(), 'agwargon-nostudio-'));
    expect(resolveStudioLaunch('cmd.exe', batArgs, { LOCALAPPDATA: bare } as NodeJS.ProcessEnv, 'win32')).toBeNull();
    rmSync(bare, { recursive: true, force: true });
  });

  it('never rewrites commands that are not the Roblox launcher', () => {
    expect(resolveStudioLaunch('npx', ['-y', 'some-server'], env, 'win32')).toBeNull();
    expect(resolveStudioLaunch('cmd.exe', batArgs, env, 'darwin')).toBeNull();
  });
});
