import { useEffect, useState } from 'react';
import type { AppInfo, AppSettings } from '../../shared/types';
import { THOUGHT_LEVELS } from '../../shared/presets';
import { api, cx } from '../lib/api';
import { Icon } from '../lib/icons';
import { useStore } from '../store/useStore';
import { ProvidersPanel } from './ProvidersPanel';
import { McpPanel } from './McpPanel';
import { SearchPanel } from './SearchPanel';
import { ToolsPanel } from './ToolsPanel';
import { SculptedSwitch } from './Sculpted';

const TABS = [
  { id: 'general', label: 'General', icon: 'sliders' },
  { id: 'providers', label: 'Providers & models', icon: 'layers' },
  { id: 'mcp', label: 'MCP servers', icon: 'plug' },
  { id: 'search', label: 'Search', icon: 'globe' },
  { id: 'tools', label: 'Tools', icon: 'terminal' },
  { id: 'appearance', label: 'Appearance', icon: 'sparkles' },
  { id: 'data', label: 'Data & privacy', icon: 'shield' },
  { id: 'about', label: 'About', icon: 'info' },
] as const;

export function Settings() {
  const tab = useStore((s) => s.settingsTab);
  const setTab = useStore((s) => s.setSettingsTab);
  const settings = useStore((s) => s.settings);
  const catalog = useStore((s) => s.toolCatalog);
  const loadTools = useStore((s) => s.loadTools);
  const [version, setVersion] = useState('1.1.0');

  useEffect(() => {
    void api.app.info().then((info) => setVersion(info.version)).catch(() => null);
    if (catalog === null) void loadTools();
  }, [catalog, loadTools]);

  return (
    <div className="settings-view">
      <nav className="settings-nav">
          <div className="settings-nav-title">Settings</div>
          {TABS.map((t) => (
            <button key={t.id} className={cx('settings-nav-item', tab === t.id && 'active')} onClick={() => setTab(t.id)}>
              <Icon name={t.icon} size={14} />
              {t.label}
            </button>
          ))}
          <div className="settings-nav-foot">
            <div>AGwargon v{version}</div>
            <div style={{ marginTop: 3 }}>{settings?.providers.length ?? 0} providers · {catalog?.length || 187} tools</div>
          </div>
      </nav>

      <div className="settings-content">
        <div className="settings-wrap">
          {tab === 'general' && <GeneralPanel />}
          {tab === 'providers' && <ProvidersPanel />}
          {tab === 'mcp' && <McpPanel />}
          {tab === 'search' && <SearchPanel />}
          {tab === 'tools' && <ToolsPanel />}
          {tab === 'appearance' && <AppearancePanel />}
          {tab === 'data' && <DataPanel />}
          {tab === 'about' && <AboutPanel />}
        </div>
      </div>
    </div>
  );
}

function GeneralPanel() {
  const settings = useStore((s) => s.settings);
  const update = useStore((s) => s.updateSettings);
  const reloadSettings = useStore((s) => s.reloadSettings);
  const [draft, setDraft] = useState<AppSettings | null>(settings);
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => { if (!dirty) setDraft(settings); }, [settings, dirty]);

  if (!draft) return null;
  const set = (patch: Partial<AppSettings>) => { setDraft({ ...draft, ...patch }); setDirty(true); };

  return (
    <div>
      <div className="settings-header">
        <div>
          <div className="settings-h1">General</div>
          <div className="settings-section-sub">Defaults for every new session. Changes apply when you press Apply.</div>
        </div>
        <button className="btn btn-primary" disabled={!dirty} onClick={async () => {
          await update({
            systemPrompt: draft.systemPrompt,
            temperature: draft.temperature,
            maxTokens: draft.maxTokens,
            maxAgentSteps: draft.maxAgentSteps,
            superMaxSteps: draft.superMaxSteps,
            defaultCooldownMs: draft.defaultCooldownMs,
            cooldownWait: draft.cooldownWait,
            cooldownMaxRetries: draft.cooldownMaxRetries,
            thoughtLevel: draft.thoughtLevel,
            superMode: draft.superMode,
            searchEnabled: draft.searchEnabled,
          });
          setDirty(false);
          setSaved(true);
          setTimeout(() => setSaved(false), 1600);
        }}>{saved ? 'Applied' : 'Apply'}</button>
      </div>

      <div className="settings-section">
        <div className="settings-section-head">
          <div>
            <div className="settings-section-title">Workspace</div>
            <div className="settings-section-sub">Every file tool is sandboxed to this folder.</div>
          </div>
        </div>
        <div className="settings-section-body">
          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-title">Workspace directory</div>
              <div className="settings-row-desc">{draft.workspaceDir}</div>
            </div>
            <div className="settings-row-ctl">
              <button className="btn btn-ghost" onClick={async () => {
                const next = await api.settings.chooseWorkspace();
                if (!next) return;
                await reloadSettings();
                setDraft((prev) => (prev ? { ...prev, workspaceDir: next.workspaceDir } : next));
              }}>Change…</button>
              <button className="btn btn-ghost" onClick={() => void api.app.openPath(draft.workspaceDir)}>Open</button>
            </div>
          </div>
        </div>
      </div>

      <div className="settings-section">
        <div className="settings-section-head">
          <div>
            <div className="settings-section-title">Agent behaviour</div>
            <div className="settings-section-sub">Thinking depth, tool loop limits and the system prompt.</div>
          </div>
        </div>
        <div className="settings-section-body">
          <label className="field">
            <span>System prompt</span>
            <textarea className="textarea" rows={8} value={draft.systemPrompt} onChange={(e) => set({ systemPrompt: e.target.value })} />
          </label>
          <div className="settings-grid-3">
            <label className="field">
              <span>Default thought level</span>
              <select className="input" value={draft.thoughtLevel} onChange={(e) => set({ thoughtLevel: e.target.value as AppSettings['thoughtLevel'] })}>
                {THOUGHT_LEVELS.map((l) => <option key={l.id} value={l.id}>{l.label} — {l.description}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Temperature · {draft.temperature.toFixed(2)}</span>
              <input type="range" min={0} max={1.4} step={0.05} value={draft.temperature} onChange={(e) => set({ temperature: Number(e.target.value) })} />
            </label>
            <label className="field">
              <span>Max output tokens</span>
              <input className="input" type="number" value={draft.maxTokens} onChange={(e) => set({ maxTokens: Number(e.target.value) })} />
            </label>
          </div>
          <div className="settings-grid-2">
            <label className="field">
              <span>Max agent steps</span>
              <input className="input" type="number" value={draft.maxAgentSteps} onChange={(e) => set({ maxAgentSteps: Number(e.target.value) })} />
            </label>
            <label className="field">
              <span>SUPER max steps</span>
              <input className="input" type="number" value={draft.superMaxSteps} onChange={(e) => set({ superMaxSteps: Number(e.target.value) })} />
            </label>
          </div>
          <div className="settings-row" style={{ border: 0, paddingLeft: 0, paddingRight: 0 }}>
            <div className="settings-row-info">
              <div className="settings-row-title">SUPER ULTRA AI THING</div>
              <div className="settings-row-desc">Multi-pass overdrive: plan, execute, verify, refine. Uses more tokens but finishes the job.</div>
            </div>
            <div className="settings-row-ctl">
              <SculptedSwitch checked={draft.superMode} label="SUPER ULTRA AI THING" onChange={(next) => set({ superMode: next })} />
            </div>
          </div>
          <div className="settings-row" style={{ border: 0, paddingLeft: 0, paddingRight: 0 }}>
            <div className="settings-row-info">
              <div className="settings-row-title">Web search tools</div>
              <div className="settings-row-desc">Let models search the web through your active search provider.</div>
            </div>
            <div className="settings-row-ctl">
              <SculptedSwitch checked={draft.searchEnabled} label="Web search tools" onChange={(next) => set({ searchEnabled: next })} />
            </div>
          </div>
        </div>
      </div>

      <div className="settings-section">
        <div className="settings-section-head">
          <div>
            <div className="settings-section-title">Cooldown &amp; rate limits</div>
            <div className="settings-section-sub">Pause calmly when a provider asks you to slow down, then continue the same task automatically.</div>
          </div>
        </div>
        <div className="settings-section-body">
          <div className="settings-row" style={{ border: 0, paddingLeft: 0, paddingRight: 0 }}>
            <div className="settings-row-info">
              <div className="settings-row-title">Pause and resume after rate limits</div>
              <div className="settings-row-desc">Instead of showing an error on a 429 or busy provider, the model relaxes through the cooldown and carries on exactly where it stopped.</div>
            </div>
            <div className="settings-row-ctl">
              <SculptedSwitch checked={draft.cooldownWait} label="Pause and resume after rate limits" onChange={(next) => set({ cooldownWait: next })} />
            </div>
          </div>
          <div className="settings-grid-2">
            <label className="field">
              <span>Default cooldown (ms)</span>
              <input className="input" type="number" min={0} step={500} value={draft.defaultCooldownMs} onChange={(e) => set({ defaultCooldownMs: Math.max(0, Number(e.target.value)) })} />
              <div className="field-hint">Used between calls when a model or provider has no cooldown of its own. 7000 ms is a good fit for 7-second limits.</div>
            </label>
            <label className="field">
              <span>Maximum pauses per request</span>
              <input className="input" type="number" min={0} max={20} value={draft.cooldownMaxRetries} onChange={(e) => set({ cooldownMaxRetries: Math.min(20, Math.max(0, Number(e.target.value))) })} />
              <div className="field-hint">How many times one request may pause and retry. Each pause honours the provider's retry delay when it sends one.</div>
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}

function AppearancePanel() {
  const settings = useStore((s) => s.settings);
  const update = useStore((s) => s.updateSettings);
  if (!settings) return null;
  const a = settings.appearance;
  const patch = (p: Partial<typeof a>) => void update({ appearance: { ...a, ...p } });

  return (
    <div>
      <div className="settings-header"><div><div className="settings-h1">Appearance</div><div className="settings-section-sub">Interface density, motion and effect intensity.</div></div></div>
      <div className="settings-section">
        <div className="settings-section-body">
          <div className="settings-grid-2">
            <label className="field">
              <span>Density</span>
              <select className="input" value={a.density} onChange={(e) => patch({ density: e.target.value as 'comfortable' | 'compact' })}>
                <option value="comfortable">Comfortable</option>
                <option value="compact">Compact</option>
              </select>
            </label>
            <label className="field">
              <span>Motion</span>
              <select className="input" value={a.motion} onChange={(e) => patch({ motion: e.target.value as 'full' | 'reduced' })}>
                <option value="full">Full — animated</option>
                <option value="reduced">Reduced</option>
              </select>
            </label>
          </div>
          <div className="settings-row" style={{ border: 0, paddingLeft: 0, paddingRight: 0 }}>
            <div className="settings-row-info"><div className="settings-row-title">ASCII / WebGL effects</div><div className="settings-row-desc">Boot loader, transitions and ambient totems.</div></div>
            <div className="settings-row-ctl"><SculptedSwitch checked={a.asciiEffects} label="ASCII effects" onChange={(next) => patch({ asciiEffects: next })} /></div>
          </div>
          <div className="settings-row" style={{ border: 0, paddingLeft: 0, paddingRight: 0 }}>
            <div className="settings-row-info"><div className="settings-row-title">Activity panel</div><div className="settings-row-desc">Show the live step feed beside the conversation.</div></div>
            <div className="settings-row-ctl"><SculptedSwitch checked={a.showActivity} label="Activity panel" onChange={(next) => patch({ showActivity: next })} /></div>
          </div>
          <label className="field">
            <span>Code font size · {a.codeFontSize}px</span>
            <input type="range" min={10} max={16} step={1} value={a.codeFontSize} onChange={(e) => patch({ codeFontSize: Number(e.target.value) })} />
          </label>
        </div>
      </div>
    </div>
  );
}

function DataPanel() {
  const pushToast = useStore((s) => s.pushToast);
  const refreshChats = useStore((s) => s.refreshChats);
  const settings = useStore((s) => s.settings);
  const update = useStore((s) => s.updateSettings);
  async function info() { return api.app.info(); }
  const [dataDir, setDataDir] = useState('');
  useEffect(() => { void info().then((i: AppInfo) => setDataDir(i.userData)).catch(() => null); }, []);

  return (
    <div>
      <div className="settings-header"><div><div className="settings-h1">Data & privacy</div><div className="settings-section-sub">Everything is stored locally. No telemetry, ever.</div></div></div>
      <div className="settings-section">
        <div className="settings-section-body">
          <div className="settings-row">
            <div className="settings-row-info"><div className="settings-row-title">Data folder</div><div className="settings-row-desc">{dataDir || 'loading…'}</div></div>
            <div className="settings-row-ctl"><button className="btn btn-ghost" onClick={() => void api.app.openPath(dataDir)}>Reveal</button></div>
          </div>
          <div className="settings-row">
            <div className="settings-row-info"><div className="settings-row-title">Export sessions</div><div className="settings-row-desc">Write every chat to a JSON bundle you choose.</div></div>
            <div className="settings-row-ctl"><button className="btn btn-ghost" onClick={async () => {
              const file = await api.chats.export();
              pushToast({ variant: file ? 'success' : 'info', title: file ? 'Exported' : 'Export cancelled', message: file || '' });
            }}>Export</button></div>
          </div>
          <div className="settings-row">
            <div className="settings-row-info"><div className="settings-row-title">Auto-save</div><div className="settings-row-desc">Persist every message and tool result the moment it lands.</div></div>
            <div className="settings-row-ctl"><SculptedSwitch checked={Boolean(settings?.data.autoSave)} label="Auto-save" onChange={(next) => {
              if (!settings) return;
              void update({ data: { ...settings.data, autoSave: next } });
            }} /></div>
          </div>
          <div className="settings-row">
            <div className="settings-row-info"><div className="settings-row-title">Delete all sessions</div><div className="settings-row-desc">Permanently remove every chat on this device.</div></div>
            <div className="settings-row-ctl"><button className="btn btn-danger" onClick={async () => {
              if (!window.confirm('Delete every session? This cannot be undone.')) return;
              await api.chats.clear();
              await refreshChats();
              pushToast({ variant: 'success', title: 'Sessions cleared', message: 'All local chats removed.' });
            }}>Delete all</button></div>
          </div>
        </div>
      </div>
    </div>
  );
}

function AboutPanel() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => { void api.app.info().then(setInfo).catch(() => null); }, []);
  return (
    <div>
      <div className="settings-header"><div><div className="settings-h1">About AGwargon</div><div className="settings-section-sub">Agent Grind · built by Ardy</div></div></div>
      <div className="settings-section">
        <div className="settings-section-body">
          <div className="notice"><Icon name="sparkles" size={14} />AGwargon is a local-first agentic workspace: any provider, any model, 187 tools, MCP everywhere, and a sculpted graphite interface.</div>
          <div className="settings-grid-2">
            <div className="settings-row"><div className="settings-row-info"><div className="settings-row-title">Version</div><div className="settings-row-desc">{info?.version || '1.0.0'}</div></div></div>
            <div className="settings-row"><div className="settings-row-info"><div className="settings-row-title">Electron</div><div className="settings-row-desc">{info?.electron || '—'} · Chromium {info?.chrome || '—'}</div></div></div>
            <div className="settings-row"><div className="settings-row-info"><div className="settings-row-title">Node</div><div className="settings-row-desc">{info?.node || '—'}</div></div></div>
            <div className="settings-row"><div className="settings-row-info"><div className="settings-row-title">Platform</div><div className="settings-row-desc">{info?.platform || '—'}</div></div></div>
          </div>
          <div className="settings-row">
            <div className="settings-row-info"><div className="settings-row-title">Workspace</div><div className="settings-row-desc">{info?.workspace || '—'}</div></div>
            <div className="settings-row-ctl"><button className="btn btn-ghost" onClick={() => info && void api.app.openPath(info.workspace)}>Open</button></div>
          </div>
        </div>
      </div>
    </div>
  );
}
