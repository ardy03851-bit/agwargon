import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon, type IconName } from '../lib/icons';
import { cx, relativeTime } from '../lib/api';
import { useStore } from '../store/useStore';

const NAV: { id: string; label: string; icon: IconName; tab?: string }[] = [
  { id: 'sessions', label: 'Sessions', icon: 'chat' },
  { id: 'tools', label: 'Tools', icon: 'terminal', tab: 'tools' },
  { id: 'mcp', label: 'MCP servers', icon: 'plug', tab: 'mcp' },
  { id: 'providers', label: 'Providers', icon: 'layers', tab: 'providers' },
  { id: 'settings', label: 'Settings', icon: 'settings', tab: 'general' },
];

export function Sidebar() {
  const chats = useStore((s) => s.chats);
  const chat = useStore((s) => s.chat);
  const view = useStore((s) => s.view);
  const settingsTab = useStore((s) => s.settingsTab);
  const newChat = useStore((s) => s.newChat);
  const openChat = useStore((s) => s.openChat);
  const deleteChat = useStore((s) => s.deleteChat);
  const togglePin = useStore((s) => s.togglePin);
  const setView = useStore((s) => s.setView);
  const mcpCount = useStore((s) => s.settings?.mcpServers.length ?? 0);
  const providerCount = useStore((s) => s.settings?.providers.length ?? 0);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return chats;
    return chats.filter((c) => `${c.title} ${c.preview}`.toLowerCase().includes(q));
  }, [chats, query]);

  const pinned = filtered.filter((c) => c.pinned);
  const recent = filtered.filter((c) => !c.pinned);

  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <button className="new-session" onClick={() => newChat()}>
          <Icon name="plus" size={14} />
          New session
          <span className="kbd">⌘N</span>
        </button>
        {NAV.map((item) => (
          <button
            key={item.id}
            className={cx('nav-item', view === 'settings' && settingsTab === item.tab && 'active', item.id === 'sessions' && view === 'chat' && 'active')}
            onClick={() => {
              if (item.tab) setView('settings', item.tab);
              else setView('chat');
            }}
          >
            <Icon name={item.icon} size={14} />
            {item.label}
            {item.id === 'mcp' && mcpCount > 0 && <span className="nav-badge">{mcpCount}</span>}
            {item.id === 'providers' && <span className="nav-badge">{providerCount}</span>}
          </button>
        ))}
      </div>

      <div className="sidebar-scroll">
        <div className="sidebar-section" style={{ marginTop: 8 }}>
          <input
            ref={searchRef}
            className="input"
            style={{ height: 28, fontSize: 11.5, marginBottom: 8 }}
            placeholder="Search sessions"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        {pinned.length > 0 && (
          <div className="sidebar-section">
            <div className="sidebar-label">Pinned</div>
            {pinned.map((c) => (
              <SessionRow
                key={c.id}
                id={c.id}
                title={c.title}
                meta={relativeTime(c.updatedAt)}
                active={chat?.id === c.id}
                onOpen={() => void openChat(c.id)}
                onPin={() => void togglePin(c.id)}
                onDelete={() => void deleteChat(c.id)}
              />
            ))}
          </div>
        )}

        <div className="sidebar-section">
          <div className="sidebar-label">
            Recent
            <span>{recent.length}</span>
          </div>
          {recent.length === 0 && <div className="sidebar-empty">{query ? 'No matches' : 'No sessions yet'}</div>}
          {recent.map((c) => (
            <SessionRow
              key={c.id}
              id={c.id}
              title={c.title}
              meta={relativeTime(c.updatedAt)}
              active={chat?.id === c.id}
              onOpen={() => void openChat(c.id)}
              onPin={() => void togglePin(c.id)}
              onDelete={() => void deleteChat(c.id)}
            />
          ))}
        </div>
      </div>

      <div className="sidebar-foot">
        <button className="user-card" onClick={() => setView('settings', 'about')}>
          <div className="user-avatar">AR</div>
          <div className="user-info">
            <div className="user-name">Ardy</div>
            <div className="user-plan">AGwargon local</div>
          </div>
          <Icon name="settings" size={13} />
        </button>
      </div>
    </aside>
  );
}

function SessionRow({ title, meta, active, onOpen, onPin, onDelete }: {
  title: string; meta: string; active: boolean; id: string;
  onOpen: () => void; onPin: () => void; onDelete: () => void;
}) {
  return (
    <div className={cx('session-row', active && 'active')} onClick={onOpen} role="button" tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); }}>
      <span className="session-title">{title || 'Untitled'}</span>
      <span className="session-meta">{meta}</span>
      <div className="row-actions">
        <button className="row-act" title="Pin" onClick={(e) => { e.stopPropagation(); onPin(); }}>
          <Icon name="pin" size={11} />
        </button>
        <button className="row-act" title="Delete" onClick={(e) => { e.stopPropagation(); onDelete(); }}>
          <Icon name="trash" size={11} />
        </button>
      </div>
    </div>
  );
}
