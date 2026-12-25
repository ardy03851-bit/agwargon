import { useEffect, useMemo, useState } from 'react';
import type { ToolSettings } from '../../shared/types';
import { api, cx } from '../lib/api';
import { Icon } from '../lib/icons';
import { useStore } from '../store/useStore';
import { SculptedSwitch } from './Sculpted';

export function ToolsPanel() {
  const catalog = useStore((s) => s.toolCatalog) ?? [];
  const categories = useStore((s) => s.toolCategories) ?? [];
  const settings = useStore((s) => s.settings);
  const reload = useStore((s) => s.reloadSettings);
  const loadTools = useStore((s) => s.loadTools);
  useEffect(() => { if (!catalog.length) void loadTools(); }, [catalog.length, loadTools]);

  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<string>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalog.filter((t) =>
      (cat === 'all' || t.category === cat) &&
      (!q || `${t.name} ${t.description}`.toLowerCase().includes(q)));
  }, [catalog, query, cat]);

  const disabled = new Set(settings?.tools.disabled ?? []);

  async function setGroup(names: string[], enabled: boolean) {
    const set = new Set(settings?.tools.disabled ?? []);
    for (const name of names) { if (enabled) set.delete(name); else set.add(name); }
    await patchTools({ disabled: [...set] });
  }

  async function patchTools(patch: Partial<ToolSettings>) {
    if (!settings) return;
    await api.settings.update({ tools: { ...settings.tools, ...patch } });
    await reload();
    await loadTools();
  }

  return (
    <div>
      <div className="settings-section">
        <div className="settings-section-head">
          <div>
            <div className="settings-section-title">Agent tools</div>
            <div className="settings-section-sub">{catalog.length} tools available to every model. The agent discovers them through the tool gateway.</div>
          </div>
          <button className="btn btn-ghost" onClick={() => void loadTools()}><Icon name="refresh" size={13} /> Refresh</button>
        </div>
        <div className="settings-section-body">
          <div className="settings-grid-3">
            <label className="field">
              <span>Approval mode</span>
              <select className="input" value={settings?.tools.approvalMode ?? 'auto'}
                onChange={(e) => void patchTools({ approvalMode: e.target.value as 'auto' | 'confirm' | 'strict' })}>
                <option value="auto">Auto — never ask</option>
                <option value="confirm">Confirm risky tools</option>
                <option value="strict">Strict — confirm all writes</option>
              </select>
            </label>
            <label className="field">
              <span>Expose all schemas</span>
              <select className="input" value={settings?.tools.exposeAll ? 'yes' : 'no'}
                onChange={(e) => void patchTools({ exposeAll: e.target.value === 'yes' })}>
                <option value="no">Gateway only (recommended)</option>
                <option value="yes">Every tool, every call</option>
              </select>
            </label>
            <div className="field">
              <span>Capabilities</span>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', height: 32 }}>
                <SculptedSwitch checked={Boolean(settings?.tools.allowShell)} label="Allow shell" onChange={(next) => void patchTools({ allowShell: next })} />
                <span style={{ fontSize: 11.5, color: 'var(--text-3)' }}>Shell</span>
                <SculptedSwitch checked={Boolean(settings?.tools.allowNetwork)} label="Allow network" onChange={(next) => void patchTools({ allowNetwork: next })} />
                <span style={{ fontSize: 11.5, color: 'var(--text-3)' }}>Network</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="settings-section">
        <div className="settings-section-head">
          <div>
            <div className="settings-section-title">Tool browser</div>
            <div className="settings-section-sub">Toggle any tool off to hide it from the model.</div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <input className="input input-sm" placeholder="Search tools" value={query} onChange={(e) => setQuery(e.target.value)} style={{ width: 200 }} />
            <select className="input input-sm" value={cat} onChange={(e) => setCat(e.target.value)} style={{ width: 150 }}>
              <option value="all">All categories</option>
              {categories.map((c) => <option key={c.category} value={c.category}>{c.category} ({c.count})</option>)}
            </select>
          </div>
        </div>
        <div className="settings-section-body">
          {filtered.length === 0 && <div className="empty-box">No tools match.</div>}
          {categories.filter((c) => cat === 'all' || c.category === cat).map((group) => {
            const tools = filtered.filter((t) => t.category === group.category);
            if (!tools.length) return null;
            return (
              <div key={group.category} className="tool-cat">
                <div className="tool-cat-head">
                  {group.category}<span>{tools.length}</span>
                  <div className="tool-cat-actions">
                    <button className="btn btn-ghost btn-mini" onClick={() => void setGroup(tools.map((t) => t.name), true)}>Enable all</button>
                    <button className="btn btn-ghost btn-mini" onClick={() => void setGroup(tools.map((t) => t.name), false)}>Disable all</button>
                  </div>
                </div>
                <div className="settings-grid-2">
                  {tools.map((t) => (
                    <div key={t.name} className="tool-tile" style={{ opacity: disabled.has(t.name) ? 0.5 : 1 }}>
                      <div className="tool-tile-name">
                        {t.name}
                        <span className="tag" style={{ marginLeft: 'auto' }}>{t.risk}</span>
                      </div>
                      <div className="tool-tile-desc">{t.description}</div>
                      <div style={{ marginTop: 8 }}>
                        <SculptedSwitch
                          checked={!disabled.has(t.name)}
                          label={`Enable ${t.name}`}
                          onChange={async (next) => {
                            const set2 = new Set(disabled);
                            if (next) set2.delete(t.name); else set2.add(t.name);
                            await patchTools({ disabled: [...set2] });
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
