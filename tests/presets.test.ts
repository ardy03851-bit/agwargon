import { describe, expect, it } from 'vitest';
import { FEATURED_MCP_KEYS, MCP_PRESETS, PROVIDER_PRESETS, SEARCH_PRESETS, THOUGHT_LEVELS, QUICK_SUGGESTIONS, DEFAULT_SYSTEM_PROMPT, SUPER_MODE, mcpPresetsFor } from '../shared/presets';

describe('provider presets', () => {
  it('has unique ids and required fields', () => {
    const ids = PROVIDER_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of PROVIDER_PRESETS) {
      expect(p.name.length).toBeGreaterThan(1);
      expect(p.baseUrl).toMatch(/^https?:\/\//);
      expect(['openai', 'anthropic', 'google', 'openai-compatible']).toContain(p.kind);
      expect(Array.isArray(p.models)).toBe(true);
      expect(p.models.length).toBeGreaterThan(0);
      for (const m of p.models) expect(m.id.length).toBeGreaterThan(0);
    }
  });

  it('preset model ids are unique per provider', () => {
    for (const p of PROVIDER_PRESETS) {
      const ids = p.models.map((m) => m.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});

describe('search presets', () => {
  it('includes the Red AI EU preset', () => {
    const red = SEARCH_PRESETS.find((p) => p.id === 'redai');
    expect(red).toBeTruthy();
    expect(red?.baseUrl).toContain('search.redai.pl');
    expect(red?.secretKey).toBe('search.redai');
  });

  it('has unique ids and https endpoints', () => {
    const ids = SEARCH_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of SEARCH_PRESETS) expect(p.baseUrl).toMatch(/^https?:\/\//);
  });
});

describe('mcp presets', () => {
  it('has unique ids with transport config', () => {
    const ids = MCP_PRESETS.map((p) => p.key);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of MCP_PRESETS) {
      expect(p.name!.length).toBeGreaterThan(1);
      const hasStdio = Boolean(p.command);
      const hasHttp = Boolean(p.url);
      expect(hasStdio || hasHttp).toBe(true);
    }
  });
});

describe('thought levels', () => {
  it('exposes six levels including super with colours', () => {
    expect(THOUGHT_LEVELS).toHaveLength(6);
    for (const l of THOUGHT_LEVELS) {
      expect(l.id).toBeTruthy();
      expect(l.label.length).toBeGreaterThan(2);
      expect(l.color).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(THOUGHT_LEVELS.map((l) => l.id)).toContain('super');
  });

  it('SUPER mode raises effort and steps', () => {
    expect(SUPER_MODE.passes.length).toBeGreaterThanOrEqual(4);
    expect(SUPER_MODE.name.toLowerCase()).toContain('super');
  });
});

describe('suggestions and prompt', () => {
  it('ships quick suggestions that are usable prompts', () => {
    expect(QUICK_SUGGESTIONS.length).toBeGreaterThan(3);
    for (const s of QUICK_SUGGESTIONS) {
      expect(s.title.length).toBeGreaterThan(2);
      expect(s.prompt.length).toBeGreaterThan(10);
    }
  });

  it('default system prompt names the agent', () => {
    expect(DEFAULT_SYSTEM_PROMPT).toContain('AGwargon');
  });
});

describe('MCP studio presets', () => {
  it('ships first-class Roblox Studio and Figma presets', () => {
    const keys = MCP_PRESETS.map((p) => p.key);
    expect(keys).toContain('roblox-studio');
    expect(keys).toContain('figma-desktop');
    expect(keys).toContain('figma-remote');
    for (const key of FEATURED_MCP_KEYS) {
      expect(MCP_PRESETS.some((p) => p.key === key)).toBe(true);
    }
  });

  it('featured presets have setup guidance and docs links', () => {
    for (const preset of MCP_PRESETS.filter((p) => FEATURED_MCP_KEYS.includes(p.key))) {
      expect(preset.description.length).toBeGreaterThan(10);
      expect(preset.setup, `${preset.key} needs setup steps`).toBeTruthy();
      expect(preset.docs, `${preset.key} needs a docs link`).toMatch(/^https:\/\//);
      expect(preset.name.length).toBeGreaterThan(1);
      expect(['stdio', 'http']).toContain(preset.transport);
    }
  });

  it('filters platform-specific presets', () => {
    const win = mcpPresetsFor('win32').map((p) => p.key);
    const mac = mcpPresetsFor('darwin').map((p) => p.key);
    const linux = mcpPresetsFor('linux').map((p) => p.key);
    expect(win).toContain('roblox-studio');
    expect(win).not.toContain('roblox-studio-mac');
    expect(mac).toContain('roblox-studio-mac');
    expect(mac).not.toContain('roblox-studio');
    // Cross-platform presets survive every filter.
    expect(linux).toContain('figma-desktop');
    expect(linux).toContain('roblox-studio-bridge');
    expect(linux).not.toContain('roblox-studio');
  });

  it('keeps preset keys unique', () => {
    const keys = MCP_PRESETS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
