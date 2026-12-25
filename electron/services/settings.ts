import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { JsonStore } from './store';
import { secrets } from './secrets';
import { PROVIDER_PRESETS, SEARCH_PRESETS, DEFAULT_SYSTEM_PROMPT, CURRENT_SETTINGS_VERSION } from '../../shared/presets';
import type { AppSettings, ProviderConfig, SearchProviderConfig, ModelConfig } from '../../shared/types';

/** Build-time defaults (gitignored) can pre-seed keys such as the Red AI search key. */
function generatedDefaults(): Record<string, string> {
  try {
    const p = path.join(__dirname, 'assets', 'defaults.json');
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch { /* ignore */ }
  return {};
}

export function makeProviderFromPreset(preset: (typeof PROVIDER_PRESETS)[number]): ProviderConfig {
  return {
    id: preset.id,
    name: preset.name,
    kind: preset.kind,
    baseUrl: preset.baseUrl,
    secretKey: `provider.${preset.id}`,
    models: preset.models.map((mm) => ({
      id: mm.id,
      label: mm.label,
      contextWindow: mm.contextWindow,
      maxOutput: mm.maxOutput,
      supportsTools: mm.supportsTools ?? true,
      supportsVision: mm.supportsVision ?? false,
      supportsReasoning: mm.supportsReasoning ?? false,
      reasoningStyle: mm.reasoningStyle ?? 'none',
    })),
    cooldownMs: 0,
    enabled: true,
    logo: preset.logoDomain ? `domain:${preset.logoDomain}` : preset.logoSlug ? `slug:${preset.logoSlug}` : undefined,
    website: preset.website,
    docsUrl: preset.docsUrl,
    notes: preset.notes,
    createdAt: Date.now(),
  };
}

function defaultSettings(): AppSettings {
  const providers = PROVIDER_PRESETS.map(makeProviderFromPreset);
  const searches: SearchProviderConfig[] = SEARCH_PRESETS.map((s) => ({
    ...s,
    createdAt: Date.now(),
  }));
  const home = app.getPath('documents');
  return {
    version: CURRENT_SETTINGS_VERSION,
    providers,
    activeProviderId: 'openai',
    activeModelId: 'gpt-4.1',
    mcpServers: [],
    searchProviders: searches,
    activeSearchId: 'redai',
    searchEnabled: true,
    thoughtLevel: 'medium',
    superMode: false,
    defaultCooldownMs: 7000,
    cooldownWait: true,
    cooldownMaxRetries: 6,
    maxAgentSteps: 16,
    superMaxSteps: 48,
    temperature: 0.45,
    maxTokens: 16384,
    systemPrompt: DEFAULT_SYSTEM_PROMPT,
    projects: [],
    workspaceDir: path.join(home, 'AGwargon'),
    tools: {
      enabled: [],
      disabled: [],
      approvalMode: 'auto',
      allowShell: true,
      allowNetwork: true,
    },
    appearance: {
      density: 'comfortable',
      motion: 'full',
      asciiEffects: true,
      showActivity: true,
      codeFontSize: 12,
    },
    data: { autoSave: true, telemetry: false },
    onboardingComplete: false,
    updatedAt: Date.now(),
  };
}

class SettingsService {
  private store: JsonStore<AppSettings>;
  private seeded = false;

  constructor() {
    this.store = new JsonStore<AppSettings>('settings', defaultSettings());
    this.migrate();
    this.seedKeys();
  }

  private migrate() {
    const s = this.store.get();
    if (!s.version) s.version = CURRENT_SETTINGS_VERSION;
    let changed = false;
    // A hand-edited or half-written settings file must never take the app down
    // on boot: repair the shape first, then apply the real migrations.
    if (!Array.isArray(s.providers)) { s.providers = []; changed = true; }
    if (!Array.isArray(s.searchProviders)) { s.searchProviders = []; changed = true; }
    if (!Array.isArray(s.mcpServers)) { s.mcpServers = []; changed = true; }
    if (!Array.isArray(s.projects)) { s.projects = []; changed = true; }
    const defaults = defaultSettings();
    for (const key of ['tools', 'appearance', 'data'] as const) {
      const current = (s as any)[key];
      if (!current || typeof current !== 'object') {
        (s as any)[key] = { ...(defaults as any)[key] };
        changed = true;
      } else {
        const merged = { ...(defaults as any)[key], ...current };
        if (Object.keys(merged).length !== Object.keys(current).length) changed = true;
        (s as any)[key] = merged;
      }
    }
    if (typeof s.cooldownWait !== 'boolean') { s.cooldownWait = true; changed = true; }
    if (!Number.isFinite(s.cooldownMaxRetries) || s.cooldownMaxRetries < 0) { s.cooldownMaxRetries = 6; changed = true; }
    if (!Number.isFinite(s.defaultCooldownMs) || s.defaultCooldownMs < 0) { s.defaultCooldownMs = 7000; changed = true; }
    // Ensure any provider added by a newer build appears once.
    const known = new Set(s.providers.map((p) => p.id));
    for (const preset of PROVIDER_PRESETS) {
      if (!known.has(preset.id)) {
        s.providers.push(makeProviderFromPreset(preset));
        changed = true;
      }
    }
    for (const preset of SEARCH_PRESETS) {
      if (!s.searchProviders.some((x) => x.id === preset.id)) {
        s.searchProviders.push({ ...preset, createdAt: Date.now() });
        changed = true;
      }
    }
    if (changed) this.store.set(s);
  }

  private seedKeys() {
    if (this.seeded) return;
    this.seeded = true;
    const gen = generatedDefaults();
    // Seed the Red AI EU search key provided for this build, once.
    const redai = gen.redaiKey || process.env.AGWARGON_REDAI_KEY || '';
    if (redai && !secrets.get('search.redai') && !fs.existsSync(path.join(app.getPath('userData'), 'data', '.seeded'))) {
      secrets.set('search.redai', redai);
      try {
        fs.mkdirSync(path.join(app.getPath('userData'), 'data'), { recursive: true });
        fs.writeFileSync(path.join(app.getPath('userData'), 'data', '.seeded'), new Date().toISOString());
      } catch { /* ignore */ }
    }
  }

  private hydrate(s: AppSettings): AppSettings {
    return {
      ...s,
      providers: s.providers.map((p) => ({
        ...p,
        hasKey: secrets.has(p.secretKey),
        keyHint: secrets.hint(p.secretKey),
      })),
      searchProviders: s.searchProviders.map((p) => ({
        ...p,
        hasKey: p.secretKey ? secrets.has(p.secretKey) : false,
        keyHint: p.secretKey ? secrets.hint(p.secretKey) : '',
      })),
    };
  }

  get(): AppSettings {
    return this.hydrate(this.store.get());
  }

  raw(): AppSettings {
    return this.store.get();
  }

  update(patch: Partial<AppSettings>): AppSettings {
    const current = this.store.get();
    const next: AppSettings = { ...current, ...patch, updatedAt: Date.now() };
    // Nested groups merge instead of replacing. A caller that sends a partial
    // `tools` or `appearance` object must not erase the sibling keys.
    for (const key of ['tools', 'appearance', 'data'] as const) {
      const incoming = (patch as any)[key];
      if (incoming && typeof incoming === 'object' && !Array.isArray(incoming)) {
        (next as any)[key] = { ...(current as any)[key], ...incoming };
      }
    }
    this.store.set(next);
    return this.hydrate(next);
  }

  setProviderKey(providerId: string, key: string) {
    const s = this.store.get();
    const provider = s.providers.find((p) => p.id === providerId);
    if (!provider) throw new Error('Provider not found');
    secrets.set(provider.secretKey, key.trim());
    return this.get();
  }

  addProvider(input: Partial<ProviderConfig> & { name: string; kind: ProviderConfig['kind']; baseUrl: string }): AppSettings {
    const s = this.store.get();
    const id = input.id && !s.providers.some((p) => p.id === input.id)
      ? input.id
      : `custom-${crypto.randomBytes(4).toString('hex')}`;
    const provider: ProviderConfig = {
      id,
      name: input.name,
      kind: input.kind,
      baseUrl: input.baseUrl.replace(/\/+$/, ''),
      secretKey: `provider.${id}`,
      headers: input.headers,
      authStyle: input.authStyle ?? 'bearer',
      models: (input.models ?? []).map((mm) => ({ ...mm })),
      cooldownMs: input.cooldownMs ?? 0,
      enabled: input.enabled ?? true,
      isCustom: true,
      logo: input.logo,
      website: input.website,
      docsUrl: input.docsUrl,
      notes: input.notes,
      createdAt: Date.now(),
    };
    s.providers.push(provider);
    this.store.set(s);
    return this.get();
  }

  updateProvider(id: string, patch: Partial<ProviderConfig>): AppSettings {
    const s = this.store.get();
    const idx = s.providers.findIndex((p) => p.id === id);
    if (idx < 0) throw new Error('Provider not found');
    s.providers[idx] = { ...s.providers[idx], ...patch, id, secretKey: s.providers[idx].secretKey };
    this.store.set(s);
    return this.get();
  }

  removeProvider(id: string): AppSettings {
    const s = this.store.get();
    const provider = s.providers.find((p) => p.id === id);
    s.providers = s.providers.filter((p) => p.id !== id);
    if (provider) secrets.delete(provider.secretKey);
    if (s.activeProviderId === id && s.providers[0]) {
      s.activeProviderId = s.providers[0].id;
      s.activeModelId = s.providers[0].models[0]?.id ?? '';
    }
    this.store.set(s);
    return this.get();
  }

  addModels(providerId: string, models: ModelConfig[]): AppSettings {
    const s = this.store.get();
    const provider = s.providers.find((p) => p.id === providerId);
    if (!provider) throw new Error('Provider not found');
    const existing = new Map(provider.models.map((mm) => [mm.id, mm]));
    for (const model of models) {
      existing.set(model.id, { ...existing.get(model.id), ...model });
    }
    provider.models = Array.from(existing.values());
    this.store.set(s);
    return this.get();
  }

  removeModel(providerId: string, modelId: string): AppSettings {
    const s = this.store.get();
    const provider = s.providers.find((p) => p.id === providerId);
    if (provider) {
      provider.models = provider.models.filter((mm) => mm.id !== modelId);
      if (provider.models.length === 0 && s.activeProviderId === providerId) {
        s.activeModelId = '';
      }
      this.store.set(s);
    }
    return this.get();
  }

  searchProvider(id: string): SearchProviderConfig | undefined {
    return this.store.get().searchProviders.find((p) => p.id === id);
  }

  setSearchKey(id: string, key: string): AppSettings {
    const s = this.store.get();
    const sp = s.searchProviders.find((p) => p.id === id);
    if (!sp) throw new Error('Search provider not found');
    if (!sp.secretKey) throw new Error('This search provider does not use an API key');
    secrets.set(sp.secretKey, key.trim());
    return this.get();
  }

  upsertSearchProvider(input: Partial<SearchProviderConfig> & { name: string; kind: SearchProviderConfig['kind']; baseUrl: string }): AppSettings {
    const s = this.store.get();
    const idx = input.id ? s.searchProviders.findIndex((p) => p.id === input.id) : -1;
    if (idx >= 0) {
      s.searchProviders[idx] = { ...s.searchProviders[idx], ...input, id: s.searchProviders[idx].id } as SearchProviderConfig;
    } else {
      const id = input.id || `search-${crypto.randomBytes(4).toString('hex')}`;
      s.searchProviders.push({
        id, name: input.name, kind: input.kind, baseUrl: input.baseUrl,
        secretKey: `search.${id}`, enabled: input.enabled ?? false,
        options: input.options ?? {}, logo: input.logo, createdAt: Date.now(),
      });
    }
    this.store.set(s);
    return this.get();
  }

  removeSearchProvider(id: string): AppSettings {
    const s = this.store.get();
    s.searchProviders = s.searchProviders.filter((p) => p.id !== id);
    if (s.activeSearchId === id) s.activeSearchId = s.searchProviders[0]?.id ?? '';
    this.store.set(s);
    return this.get();
  }

  flush() {
    return this.store.flush();
  }

  flushSync() {
    this.store.flushSync();
  }
}

let instance: SettingsService | null = null;
export function settingsService(): SettingsService {
  if (!instance) instance = new SettingsService();
  return instance;
}
export type { SettingsService };
