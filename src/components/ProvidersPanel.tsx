import { useEffect, useMemo, useState } from 'react';
import type { ModelConfig, ProviderConfig, ProviderKind } from '../../shared/types';
import { PROVIDER_PRESETS } from '../../shared/presets';
import { api, cx } from '../lib/api';
import { Icon } from '../lib/icons';
import { useStore } from '../store/useStore';
import { SculptedSwitch } from './Sculpted';

export function ProvidersPanel() {
  const settings = useStore((s) => s.settings);
  const logos = useStore((s) => s.logos);
  const resolveLogo = useStore((s) => s.resolveLogo);
  const reload = useStore((s) => s.reloadSettings);
  const pushToast = useStore((s) => s.pushToast);
  const [wizard, setWizard] = useState<{ mode: 'add' } | { mode: 'edit'; id: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    for (const p of settings?.providers ?? []) {
      void resolveLogo(`provider:${p.id}`, p.name, p.logo || p.website || p.baseUrl);
    }
  }, [settings?.providers, resolveLogo]);

  const providers = settings?.providers ?? [];

  return (
    <div>
      <div className="settings-section">
        <div className="settings-section-head">
          <div>
            <div className="settings-section-title">Providers</div>
            <div className="settings-section-sub">Any OpenAI-compatible endpoint, proxy or native API. Keys are stored encrypted on this device.</div>
          </div>
          <button className="btn btn-primary" onClick={() => setWizard({ mode: 'add' })}>
            <Icon name="plus" size={13} /> Add provider
          </button>
        </div>

        <div className="settings-section-body">
          <div className="provider-list">
            {providers.map((p) => {
              const logo = logos[`provider:${p.id}`];
              const active = settings?.activeProviderId === p.id;
              return (
                <div key={p.id} className={cx('provider-row', active && 'active')}>
                  <div className="provider-logo">
                    {logo ? <img src={logo} alt="" /> : <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10 }}>{p.name.slice(0, 2).toUpperCase()}</span>}
                  </div>
                  <div className="provider-main">
                    <div className="provider-name">
                      {p.name}
                      {active && <span className="tag" style={{ color: 'var(--sage-lt)', borderColor: 'rgba(82,179,125,.3)' }}>active</span>}
                      {p.isCustom && <span className="tag">custom</span>}
                    </div>
                    <div className="provider-sub">
                      {p.kind} · {p.baseUrl.replace(/^https?:\/\//, '')} · {p.hasKey ? (p.keyHint || 'key set') : 'no key'}
                    </div>
                  </div>
                  <div className="provider-side">
                    <span className="provider-count">{p.models.length} models</span>
                    <button className="btn-icon" title="Refresh provider icon" onClick={() => void resolveLogo(`provider:${p.id}`, p.name, p.logo || p.website || p.baseUrl, true)}>
                      <Icon name="refresh" size={12} />
                    </button>
                    <button className="btn btn-ghost" onClick={() => setWizard({ mode: 'edit', id: p.id })}>Manage</button>
                    <SculptedSwitch
                      checked={p.enabled}
                      label={p.enabled ? 'Disable provider' : 'Enable provider'}
                      onChange={async (next) => {
                        await api.settings.updateProvider(p.id, { enabled: next });
                        await reload();
                      }}
                    />
                    <button
                      className="btn-icon"
                      title="Remove provider"
                      onClick={async () => {
                        if (!window.confirm(`Remove ${p.name}? Models and the stored key stay untouched in the vault.`)) return;
                        await api.settings.removeProvider(p.id);
                        await reload();
                      }}
                    >
                      <Icon name="trash" size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
            {providers.length === 0 && <div className="empty-box">No providers yet. Add one to start a session.</div>}
          </div>
        </div>
      </div>

      <div className="settings-section">
        <div className="settings-section-head">
          <div>
            <div className="settings-section-title">Model catalogue</div>
            <div className="settings-section-sub">Every model you add is available from the model picker in the top bar.</div>
          </div>
          <button
            className="btn btn-ghost"
            disabled={busy === 'all'}
            onClick={async () => {
              setBusy('all');
              let added = 0;
              for (const p of providers) {
                if (!p.enabled) continue;
                try {
                  const res = await api.llm.listModels(p.id);
                  if (res.ok && res.models.length) {
                    const existing = new Set(p.models.map((m) => m.id));
                    const fresh = res.models.filter((id) => !existing.has(id)).slice(0, 60);
                    if (fresh.length) {
                      await api.settings.addModels(p.id, fresh.map((id) => ({ id, label: id })));
                      added += fresh.length;
                    }
                  }
                } catch { /* provider may not support listing */ }
              }
              await reload();
              setBusy(null);
              pushToast({ variant: 'success', title: 'Model sync', message: added ? `Added ${added} models.` : 'No new models found.' });
            }}
          >
            {busy === 'all' ? 'Syncing…' : 'Sync all providers'}
          </button>
        </div>
        <div className="settings-section-body">
          {providers.map((p) => (
            <ModelList key={p.id} provider={p} />
          ))}
        </div>
      </div>

      {wizard && (
        <ProviderWizard
          provider={wizard.mode === 'edit' ? providers.find((p) => p.id === wizard.id) : undefined}
          onClose={() => setWizard(null)}
        />
      )}
    </div>
  );
}

function ModelList({ provider }: { provider: ProviderConfig }) {
  const reload = useStore((s) => s.reloadSettings);
  const settings = useStore((s) => s.settings);
  const logos = useStore((s) => s.logos);
  const resolveLogo = useStore((s) => s.resolveLogo);
  const [id, setId] = useState('');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    void resolveLogo(`provider:${provider.id}`, provider.name, provider.logo || provider.website || provider.baseUrl);
    for (const m of provider.models) {
      void resolveLogo(`model:${provider.id}:${m.id}`, `${m.label || m.id}`, provider.logo || provider.website || provider.baseUrl);
    }
  }, [provider, resolveLogo]);

  if (!open) {
    return (
      <button className="settings-row" style={{ width: '100%', textAlign: 'left' }} onClick={() => setOpen(true)}>
        <div className="settings-row-info">
          <div className="settings-row-title">{provider.name}</div>
          <div className="settings-row-desc">{provider.models.map((m) => m.label || m.id).slice(0, 6).join(' · ') || 'No models'}{provider.models.length > 6 ? ` · +${provider.models.length - 6}` : ''}</div>
        </div>
        <div className="settings-row-ctl"><Icon name="chevron" size={12} /></div>
      </button>
    );
  }

  return (
    <div className="provider-list" style={{ marginBottom: 12 }}>
      <div className="settings-row" style={{ alignItems: 'center' }}>
        <div className="settings-row-info">
          <div className="settings-row-title">{provider.name} models</div>
          <div className="settings-row-desc">{provider.hasKey ? 'Key configured' : 'No API key yet — add one in Manage'}</div>
        </div>
        <div className="settings-row-ctl">
          <button className="btn btn-ghost" onClick={() => setOpen(false)}>Collapse</button>
          <button className="btn btn-ghost" onClick={async () => setOpen(false)}>Done</button>
        </div>
      </div>
      {provider.models.map((m) => (
        <div key={m.id} className="model-row">
          <div className="model-logo">
            {(() => {
              const own = logos[`model:${provider.id}:${m.id}`];
              const fallback = logos[`provider:${provider.id}`];
              return own || fallback ? <img src={own || fallback} alt="" /> : null;
            })()}
          </div>
          <div className="model-info">
            <div className="model-name">{m.label || m.id}</div>
            <div className="model-id">{m.id}</div>
          </div>
          <div className="model-tags">
            {m.supportsTools !== false && <span className="tag">tools</span>}
            {m.supportsReasoning && <span className="tag">reasoning</span>}
            {m.supportsVision && <span className="tag">vision</span>}
            {settings?.activeModelId === m.id && settings.activeProviderId === provider.id && <span className="tag" style={{ color: 'var(--sage-lt)' }}>active</span>}
          </div>
          <button className="btn-icon" title="Remove model" onClick={async () => {
            await api.settings.removeModel(provider.id, m.id);
            await reload();
          }}><Icon name="x" size={12} /></button>
        </div>
      ))}
      <div className="settings-row">
        <div className="settings-row-info">
          <input className="input" placeholder="model-id (e.g. gpt-4.1-mini)" value={id} onChange={(e) => setId(e.target.value)} />
        </div>
        <div className="settings-row-ctl">
          <button className="btn btn-ghost" onClick={async () => {
            if (!id.trim()) return;
            await api.settings.addModels(provider.id, [{ id: id.trim(), label: id.trim() }]);
            setId('');
            await reload();
          }}>Add model</button>
          <button className="btn btn-ghost" onClick={async () => {
            const res = await api.llm.listModels(provider.id);
            if (!res.ok) return;
            const existing = new Set(provider.models.map((m) => m.id));
            const fresh = res.models.filter((x) => !existing.has(x)).slice(0, 80);
            if (fresh.length) await api.settings.addModels(provider.id, fresh.map((x) => ({ id: x, label: x })));
            await reload();
          }}>Fetch from API</button>
        </div>
      </div>
    </div>
  );
}

function ProviderWizard({ provider, onClose }: { provider?: ProviderConfig; onClose: () => void }) {
  const reload = useStore((s) => s.reloadSettings);
  const pushToast = useStore((s) => s.pushToast);
  const [step, setStep] = useState(provider ? 1 : 0);
  const [presetId, setPresetId] = useState<string | null>(provider ? null : null);
  const [name, setName] = useState(provider?.name ?? '');
  const [kind, setKind] = useState<ProviderKind>(provider?.kind ?? 'openai-compatible');
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl ?? '');
  const [authStyle, setAuthStyle] = useState(provider?.authStyle ?? 'bearer');
  const [apiKey, setApiKey] = useState('');
  const [cooldown, setCooldown] = useState(String(provider?.cooldownMs ?? 0));
  const [headersJson, setHeadersJson] = useState(provider?.headers ? JSON.stringify(provider.headers, null, 2) : '');
  const [extraBody, setExtraBody] = useState(provider?.extraBody ?? '');
  const [manualModels, setManualModels] = useState('');
  const [test, setTest] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<ProviderConfig | null>(provider ?? null);

  const preset = useMemo(() => PROVIDER_PRESETS.find((p) => p.id === presetId), [presetId]);

  function applyPreset(id: string) {
    const p = PROVIDER_PRESETS.find((x) => x.id === id);
    if (!p) return;
    setPresetId(id);
    setName(p.name);
    setKind(p.kind);
    setBaseUrl(p.baseUrl);
    setAuthStyle((p as { authStyle?: typeof authStyle }).authStyle ?? 'bearer');
    setStep(1);
  }

  async function save() {
    setBusy(true);
    try {
      let headers: Record<string, string> | undefined;
      if (headersJson.trim()) headers = JSON.parse(headersJson);
      if (provider) {
        await api.settings.updateProvider(provider.id, {
          name, kind, baseUrl, authStyle, headers, extraBody: extraBody || undefined,
          cooldownMs: Number(cooldown) || 0,
        });
        if (apiKey.trim()) await api.settings.setProviderKey(provider.id, apiKey.trim());
        setCreated({ ...provider, name, kind, baseUrl });
        pushToast({ variant: 'success', title: 'Provider updated', message: `${name} saved.` });
      } else {
        const next = await api.settings.addProvider({
          name, kind, baseUrl, authStyle, headers, extraBody: extraBody || undefined,
          cooldownMs: Number(cooldown) || 0,
          models: preset?.models ?? [],
          logo: preset ? (preset.logoSlug ? `slug:${preset.logoSlug}` : preset.logoDomain ? `domain:${preset.logoDomain}` : undefined) : `domain:${baseUrl.replace(/^https?:\/\//, '').split('/')[0]}`,
          website: preset?.website,
          docsUrl: preset?.docsUrl,
          notes: preset?.notes,
        });
        const made = next.providers.find((p) => p.name === name && p.baseUrl.replace(/\/+$/, '') === baseUrl.replace(/\/+$/, ''));
        if (made && apiKey.trim()) await api.settings.setProviderKey(made.id, apiKey.trim());
        if (made) setCreated(made);
        pushToast({ variant: 'success', title: 'Provider added', message: `${name} is ready.` });
      }
      await reload();
      if (manualModels.trim() && created) {
        // handled in model step
      }
      setStep(2);
    } catch (err) {
      pushToast({ variant: 'error', title: 'Could not save provider', message: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function addManualModels() {
    if (!created || !manualModels.trim()) { onClose(); return; }
    const models: ModelConfig[] = manualModels
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((id) => ({ id, label: id, supportsTools: true }));
    await api.settings.addModels(created.id, models);
    await reload();
    pushToast({ variant: 'success', title: 'Models added', message: `${models.length} model${models.length === 1 ? '' : 's'} available.` });
    onClose();
  }

  return (
    <div className="modal-scrim" role="dialog" aria-modal onClick={onClose}>
      <div className="modal" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="modal-title">{provider ? `Manage ${provider.name}` : 'Add provider'}</div>
          <button className="btn-icon" onClick={onClose}><Icon name="x" size={13} /></button>
        </div>

        <div className="modal-body">
          {step === 0 && (
            <>
              <div className="notice"><Icon name="info" size={14} />Pick a preset for instant setup, or build a fully custom endpoint — including proxies and local runtimes.</div>
              <div className="settings-grid-3" style={{ marginTop: 12 }}>
                {PROVIDER_PRESETS.map((p) => (
                  <button key={p.id} className="tool-tile" onClick={() => applyPreset(p.id)} style={{ textAlign: 'left' }}>
                    <div className="tool-tile-name">{p.name}</div>
                    <div className="tool-tile-desc">{p.kind}</div>
                  </button>
                ))}
                <button className="tool-tile" onClick={() => { setPresetId(null); setName(''); setKind('openai-compatible'); setBaseUrl(''); setStep(1); }} style={{ textAlign: 'left' }}>
                  <div className="tool-tile-name">Custom endpoint</div>
                  <div className="tool-tile-desc">OpenAI-compatible · proxy · local</div>
                </button>
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <div className="settings-grid-2">
                <label className="field">
                  <span>Display name</span>
                  <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="My provider" />
                </label>
                <label className="field">
                  <span>API style</span>
                  <select className="input" value={kind} onChange={(e) => setKind(e.target.value as ProviderKind)}>
                    <option value="openai">OpenAI</option>
                    <option value="anthropic">Anthropic</option>
                    <option value="google">Google Gemini</option>
                    <option value="openai-compatible">OpenAI-compatible</option>
                  </select>
                </label>
              </div>
              <label className="field">
                <span>Base URL</span>
                <input className="input" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.openai.com/v1" />
              </label>
              <div className="settings-grid-2">
                <label className="field">
                  <span>Auth style</span>
                  <select className="input" value={authStyle} onChange={(e) => setAuthStyle(e.target.value as typeof authStyle)}>
                    <option value="bearer">Bearer token</option>
                    <option value="x-api-key">x-api-key header</option>
                    <option value="header">Custom header</option>
                    <option value="query">Query param</option>
                    <option value="none">No auth</option>
                  </select>
                </label>
                <label className="field">
                  <span>Cooldown (ms)</span>
                  <input className="input" type="number" value={cooldown} onChange={(e) => setCooldown(e.target.value)} placeholder="7000" />
                </label>
              </div>
              <label className="field">
                <span>API key {provider?.hasKey ? '· leave blank to keep existing' : ''}</span>
                <input className="input" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="sk-…" autoComplete="off" />
              </label>
              <label className="field">
                <span>Extra headers (JSON, optional)</span>
                <textarea className="textarea" rows={3} value={headersJson} onChange={(e) => setHeadersJson(e.target.value)} placeholder={'{ "HTTP-Referer": "https://agwargon.app" }'} />
              </label>
              <label className="field">
                <span>Extra body (JSON, optional)</span>
                <textarea className="textarea" rows={2} value={extraBody} onChange={(e) => setExtraBody(e.target.value)} placeholder={'{ "provider": { "order": ["groq"] } }'} />
              </label>
              {test && <div className={cx('notice', test.ok ? 'sage' : 'crimson')}><Icon name={test.ok ? 'check' : 'alert'} size={14} />{test.message}</div>}
            </>
          )}

          {step === 2 && (
            <>
              <div className="notice sage"><Icon name="check" size={14} />Provider saved. Add models now — press Fetch to pull the live list from the provider.</div>
              <label className="field" style={{ marginTop: 12 }}>
                <span>Models (one per line, or comma separated)</span>
                <textarea className="textarea" rows={6} value={manualModels} onChange={(e) => setManualModels(e.target.value)} placeholder={'gpt-4.1\ngpt-4.1-mini'} />
              </label>
              <div className="settings-row" style={{ border: 0 }}>
                <div className="settings-row-info"><div className="settings-row-desc">Fetch the provider catalogue and add everything at once.</div></div>
                <div className="settings-row-ctl">
                  <button className="btn btn-ghost" disabled={!created || busy} onClick={async () => {
                    if (!created) return;
                    setBusy(true);
                    const res = await api.llm.listModels(created.id).catch(() => null);
                    setBusy(false);
                    if (!res) return;
                    if (!res.ok) { pushToast({ variant: 'error', title: 'Fetch failed', message: res.message }); return; }
                    setManualModels(res.models.join('\n'));
                    pushToast({ variant: 'success', title: 'Models fetched', message: `${res.models.length} found in ${res.latencyMs}ms.` });
                  }}>{busy ? 'Fetching…' : 'Fetch models'}</button>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="modal-foot">
          {step > 0 && <button className="btn btn-ghost" onClick={() => setStep(step - 1)}>Back</button>}
          <div style={{ flex: 1 }} />
          {step === 1 && (
            <button className="btn btn-ghost" onClick={async () => {
              if (!provider && !created) { setTest({ ok: false, message: 'Save the provider first, then test.' }); return; }
              setBusy(true);
              const res = await api.llm.testProvider(provider?.id || created!.id).catch(() => null);
              setBusy(false);
              setTest(res ? { ok: res.ok, message: res.message || (res.ok ? 'Connected.' : 'Failed.') } : { ok: false, message: 'Test failed.' });
            }} disabled={busy}>Test</button>
          )}
          {step === 1 && <button className="btn btn-primary" onClick={() => void save()} disabled={busy || !name.trim() || !baseUrl.trim()}>{busy ? 'Saving…' : 'Apply'}</button>}
          {step === 2 && <button className="btn btn-primary" onClick={() => void addManualModels()}>Apply & close</button>}
        </div>
      </div>
    </div>
  );
}
