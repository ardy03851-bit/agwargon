import { useEffect, useState } from 'react';
import type { SearchProviderConfig } from '../../shared/types';
import { SEARCH_PRESETS } from '../../shared/presets';
import { api, cx } from '../lib/api';
import { Icon } from '../lib/icons';
import { useStore } from '../store/useStore';
import { SculptedSwitch } from './Sculpted';

export function SearchPanel() {
  const settings = useStore((s) => s.settings);
  const reload = useStore((s) => s.reloadSettings);
  const setSearchKey = async (id: string, key: string) => { await api.settings.setSearchKey(id, key); await reload(); };
  const providers = settings?.searchProviders ?? [];
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const missing = SEARCH_PRESETS.filter((p) => !providers.some((x) => x.id === p.id));

  return (
    <div>
      <div className="settings-section">
        <div className="settings-section-head">
          <div>
            <div className="settings-section-title">Search providers</div>
            <div className="settings-section-sub">Give models live web access. Red AI Search EU is pre-seeded with your key.</div>
          </div>
          <SculptedSwitch
            checked={Boolean(settings?.searchEnabled)}
            label="Enable search tools"
            onChange={async (next) => {
              await api.settings.update({ searchEnabled: next });
              await reload();
            }}
          />
        </div>
        <div className="settings-section-body">
          <div className="provider-list">
            {providers.map((p) => (
              <div key={p.id} className={cx('provider-row', settings?.activeSearchId === p.id && 'active')}>
                <div className="provider-logo">
                  <Icon name="globe" size={14} />
                </div>
                <div className="provider-main">
                  <div className="provider-name">
                    {p.name}
                    {settings?.activeSearchId === p.id && <span className="tag" style={{ color: 'var(--sage-lt)' }}>active</span>}
                    {p.hasKey ? <span className="tag">key</span> : p.secretKey ? <span className="tag" style={{ color: 'var(--amber)' }}>no key</span> : <span className="tag">keyless</span>}
                  </div>
                  <div className="provider-sub">{p.kind} · {p.baseUrl.replace(/^https?:\/\//, '')}{p.keyHint ? ` · ${p.keyHint}` : ''}</div>
                </div>
                <div className="provider-side">
                  <button className="btn btn-ghost" onClick={async () => {
                    setBusy(p.id);
                    const res = await api.search.run('coffee supplier dublin', { providerId: p.id }).catch((e) => ({ ok: false, message: (e as Error).message, results: [] as any[] }));
                    setBusy(null);
                    useStore.getState().pushToast({
                      variant: (res as any).results?.length ? 'success' : 'error',
                      title: `${p.name} test`,
                      message: (res as any).message || `${(res as any).results?.length ?? 0} results`,
                    });
                  }}>{busy === p.id ? 'Testing…' : 'Test'}</button>
                  <button className="btn btn-ghost" onClick={async () => {
                    await api.settings.update({ activeSearchId: p.id });
                    await reload();
                  }}>{settings?.activeSearchId === p.id ? 'Active' : 'Use'}</button>
                </div>
              </div>
            ))}
          </div>

          {providers.length === 0 && <div className="empty-box">No search providers yet.</div>}

          {providers.map((p) => p.secretKey ? (
            <div key={`key-${p.id}`} className="settings-row">
              <div className="settings-row-info">
                <div className="settings-row-title">{p.name} API key</div>
                <div className="settings-row-desc">{p.hasKey ? `Stored · ${p.keyHint || 'encrypted'}` : 'Not set'}</div>
              </div>
              <div className="settings-row-ctl" style={{ display: 'flex', gap: 6 }}>
                <input className="input input-sm" type="password" placeholder={p.hasKey ? 'Replace key…' : 'Paste key'} value={keys[p.id] ?? ''} onChange={(e) => setKeys({ ...keys, [p.id]: e.target.value })} style={{ width: 220 }} />
                <button className="btn btn-ghost" onClick={async () => {
                  await setSearchKey(p.id, keys[p.id] ?? '');
                  setKeys({ ...keys, [p.id]: '' });
                  setSaved(p.id);
                  setTimeout(() => setSaved(null), 1500);
                }}>{saved === p.id ? 'Saved' : 'Save'}</button>
              </div>
            </div>
          ) : null)}
        </div>
      </div>

      {missing.length > 0 && (
        <div className="settings-section">
          <div className="settings-section-head">
            <div>
              <div className="settings-section-title">Add a provider</div>
              <div className="settings-section-sub">Presets ship with correct endpoints. Add a key afterwards.</div>
            </div>
          </div>
          <div className="settings-section-body">
            <div className="settings-grid-3">
              {missing.map((p) => (
                <button key={p.id} className="tool-tile" style={{ textAlign: 'left' }} onClick={async () => {
                  await api.settings.upsertSearchProvider({
                    ...p,
                    createdAt: Date.now(),
                  } as SearchProviderConfig);
                  await reload();
                }}>
                  <div className="tool-tile-name">{p.name}</div>
                  <div className="tool-tile-desc">{p.notes || p.kind}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
