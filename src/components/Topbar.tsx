import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../lib/icons';
import { cx } from '../lib/api';
import { useStore } from '../store/useStore';

export function Topbar({ activityOpen, onToggleActivity }: { activityOpen: boolean; onToggleActivity: () => void }) {
  const settings = useStore((s) => s.settings);
  const chat = useStore((s) => s.chat);
  const view = useStore((s) => s.view);
  const updateSettings = useStore((s) => s.updateSettings);
  const resolveLogo = useStore((s) => s.resolveLogo);
  const logos = useStore((s) => s.logos);
  const pushToast = useStore((s) => s.pushToast);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);

  const provider = settings?.providers.find((p) => p.id === settings?.activeProviderId);
  const model = provider?.models.find((m) => m.id === settings?.activeModelId);
  const logo = provider ? logos[`provider:${provider.id}`] : undefined;

  useEffect(() => {
    if (provider) void resolveLogo(`provider:${provider.id}`, provider.name, provider.logo || provider.website || provider.baseUrl);
  }, [provider, resolveLogo]);

  useEffect(() => {
    if (!open || !settings) return;
    for (const p of settings.providers) {
      if (!p.enabled) continue;
      for (const m of p.models) {
        void resolveLogo(`model:${p.id}:${m.id}`, `${m.label || m.id}`, p.logo || p.website || p.baseUrl);
      }
    }
  }, [open, settings, resolveLogo]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const groups = useMemo(() => {
    if (!settings) return [];
    const q = query.trim().toLowerCase();
    return settings.providers
      .filter((p) => p.enabled)
      .map((p) => ({
        provider: p,
        models: p.models.filter((m) => !q || `${m.label} ${m.id} ${p.name}`.toLowerCase().includes(q)),
      }))
      .filter((g) => g.models.length > 0);
  }, [settings, query]);

  const usage = useMemo(() => {
    if (!chat) return { used: 0, total: model?.contextWindow ?? 0 };
    const last = [...chat.messages].reverse().find((m) => m.usage?.totalTokens);
    return { used: last?.usage?.totalTokens ?? 0, total: model?.contextWindow ?? 0 };
  }, [chat, model]);

  const pct = usage.total ? Math.min(100, Math.round((usage.used / usage.total) * 100)) : 0;

  function exportChat() {
    if (!chat || !chat.messages.length) return;
    const lines: string[] = [`# ${chat.title || 'AGwargon session'}`, ''];
    lines.push(`> Exported ${new Date().toLocaleString()}${model?.label ? ` · ${model.label}` : ''} · ${chat.messages.filter((m) => m.role === 'user').length} turns`, '');
    for (const m of chat.messages) {
      if (m.hidden) continue;
      if (m.role === 'system') continue;
      lines.push(m.role === 'user' ? '## You' : m.role === 'assistant' ? '## AGwargon' : '## Tool', '');
      if (m.content) lines.push(m.content, '');
      if (m.reasoning) lines.push('<details><summary>Reasoning</summary>', '', m.reasoning, '', '</details>', '');
      if (m.toolCalls?.length) {
        lines.push('<details><summary>Tool calls</summary>', '');
        for (const t of m.toolCalls) {
          lines.push('- ' + t.name + ' — ' + (t.status ?? 'done') + (t.error ? ` (${t.error})` : ''));
        }
        lines.push('', '</details>', '');
      }
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(chat.title || 'agwargon-session').replace(/[^a-z0-9-_ ]/gi, '').trim().replace(/\s+/g, '-').toLowerCase() || 'session'}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    pushToast({ variant: 'success', title: 'Chat exported', message: 'Saved as Markdown.' });
  }

  return (
    <div className="topbar">
      <div className="topbar-title">
        <span>{view === 'settings' ? 'Settings' : chat?.title || 'New session'}</span>
        {chat && chat.messages.length > 0 && (
          <>
            <i className="dot" />
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 9.5, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--text-4)' }}>
              {chat.messages.filter((m) => m.role === 'user').length} {chat.messages.filter((m) => m.role === 'user').length === 1 ? 'turn' : 'turns'}
            </span>
          </>
        )}
      </div>
      <div className="topbar-spacer" />

      <div className="topbar-actions">
        {chat && chat.messages.length > 0 && (
          <button className="btn-icon" title="Export chat as Markdown" onClick={exportChat}><Icon name="download" size={13} /></button>
        )}
        <div style={{ position: 'relative' }} ref={wrapRef}>
          <button className="model-trigger" onClick={() => setOpen((v) => !v)} title="Switch model">
            {logo
              ? <img src={logo} alt="" width={16} height={16} style={{ borderRadius: 4, objectFit: 'contain' }} />
              : <span style={{ width: 16, height: 16, borderRadius: 4, background: 'linear-gradient(145deg,#343a44,#191d23)', display: 'grid', placeItems: 'center', fontSize: 8, fontFamily: 'var(--font-mono)', color: 'var(--silver)' }}>
                {(provider?.name || 'A').slice(0, 2).toUpperCase()}
              </span>}
            <span className="mt-name">{model?.label || 'Select model'}</span>
            <Icon name="chevron" size={11} />
          </button>

          {open && (
            <div className="popover" style={{ top: 'calc(100% + 8px)', right: 0, width: 320, maxHeight: 420, overflowY: 'auto' }}>
              <div className="popover-search">
                <Icon name="search" size={12} />
                <input autoFocus placeholder="Search models" value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
              {groups.length === 0 && <div className="popover-item" style={{ color: 'var(--text-4)' }}>No models match</div>}
              {groups.map(({ provider: p, models }) => (
                <div key={p.id}>
                  <div className="popover-label">{p.name}</div>
                  {models.map((m) => (
                    <button
                      key={`${p.id}:${m.id}`}
                      className={cx('popover-item', settings?.activeProviderId === p.id && settings.activeModelId === m.id && 'selected')}
                      onClick={() => {
                        void updateSettings({ activeProviderId: p.id, activeModelId: m.id });
                        setOpen(false);
                        setQuery('');
                      }}
                    >
                      {logos[`model:${p.id}:${m.id}`]
                        ? <img src={logos[`model:${p.id}:${m.id}`]} alt="" width={14} height={14} style={{ borderRadius: 3, objectFit: 'contain', flex: 'none' }} />
                        : null}
                      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.label || m.id}</span>
                      <span style={{ marginLeft: 'auto', fontFamily: 'var(--font-mono)', fontSize: 9, color: 'var(--text-4)' }}>
                        {m.supportsTools === false ? 'chat' : 'tools'}
                      </span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>

        {usage.total > 0 && (
          <div className="usage-meter" title={`${usage.used.toLocaleString()} / ${usage.total.toLocaleString()} tokens`}>
            <span>{pct}%</span>
            <div className="usage-bar"><i style={{ width: `${Math.max(2, pct)}%` }} /></div>
          </div>
        )}

        <button className={cx('btn-icon', activityOpen && 'active')} onClick={onToggleActivity} title="Activity panel"
          style={activityOpen ? { background: 'rgba(255,255,255,.07)', color: 'var(--text)' } : undefined}>
          <Icon name="activity" size={14} />
        </button>
      </div>
    </div>
  );
}
