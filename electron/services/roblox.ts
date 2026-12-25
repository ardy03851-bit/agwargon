import fs from 'node:fs';
import path from 'node:path';

/**
 * Roblox's generated `%LOCALAPPDATA%\Roblox\mcp.bat` is a fragile launcher: it
 * hardcodes the Studio version folder it was written against, so it goes stale
 * after Studio updates, and its registry fallback is malformed cmd syntax. It
 * also breaks outright when the Windows user name contains a space.
 *
 * When we are pointed at that batch file, prefer the real StudioMCP.exe from
 * the newest installed Studio version. Anything unexpected falls back to the
 * original command, so this can only improve the odds of connecting.
 */
export function resolveStudioLaunch(
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
  exists: (p: string) => boolean = (p) => fs.existsSync(p),
  readdir: (p: string) => string[] = (p) => fs.readdirSync(p),
  mtime: (p: string) => number = (p) => fs.statSync(p).mtimeMs,
): { command: string; args: string[] } | null {
  if (platform !== 'win32') return null;
  const joined = [command, ...args].join(' ').toLowerCase();
  if (!joined.includes('mcp.bat')) return null;
  const localAppData = env.LOCALAPPDATA;
  if (!localAppData) return null;
  const versionsDir = path.join(localAppData, 'Roblox', 'Versions');
  let entries: string[] = [];
  try { entries = readdir(versionsDir); } catch { return null; }
  let best: { exe: string; at: number } | null = null;
  for (const entry of entries) {
    if (!entry.startsWith('version-')) continue;
    const exe = path.join(versionsDir, entry, 'StudioMCP.exe');
    if (!exists(exe)) continue;
    let at = 0;
    try { at = mtime(exe); } catch { at = 0; }
    if (!best || at > best.at) best = { exe, at };
  }
  if (!best) return null;
  return { command: best.exe, args: [] };
}
