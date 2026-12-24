import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = join(process.cwd(), 'electron/services/tools');
const files = readdirSync(dir).filter((f) => f.endsWith('.ts') && f !== 'index.ts' && f !== 'types.ts');

function toolsIn(file: string): string[] {
  const src = readFileSync(join(dir, file), 'utf8');
  return [...src.matchAll(/defineTool\(\s*\{[\s\S]*?name:\s*'([a-z0-9_]+)'/g)].map((m) => m[1]);
}

describe('tool registry', () => {
  it('ships at least 100 tools', () => {
    const all = files.flatMap(toolsIn);
    expect(all.length).toBeGreaterThanOrEqual(100);
    expect(new Set(all).size).toBe(all.length);
  });

  it('spreads tools across many capability areas', () => {
    expect(files.length).toBeGreaterThanOrEqual(10);
  });

  it('every tool file has a description for each tool', () => {
    for (const file of files) {
      const src = readFileSync(join(dir, file), 'utf8');
      const defs = src.match(/defineTool\(/g)?.length ?? 0;
      const descs = src.match(/description:\s*'/g)?.length ?? 0;
      expect(descs).toBeGreaterThanOrEqual(defs);
    }
  });

  it('exposes the agent, filesystem, archive and browser families', () => {
    const all = files.flatMap(toolsIn).join(',');
    expect(all).toMatch(/fs_/);
    expect(all).toMatch(/agent_/);
    expect(all).toMatch(/archive_|zip_/);
    expect(all).toMatch(/browser_|web_/);
  });
});
