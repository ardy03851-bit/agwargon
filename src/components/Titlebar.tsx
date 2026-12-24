import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { Icon } from '../lib/icons';
import { useStore } from '../store/useStore';

export function Titlebar() {
  const [maximized, setMaximized] = useState(false);
  const chat = useStore((s) => s.chat);
  const view = useStore((s) => s.view);
  const settingsTab = useStore((s) => s.settingsTab);

  useEffect(() => {
    void api.win.isMaximized().then(setMaximized).catch(() => null);
    const off = api.win.onMaximized(setMaximized);
    return off;
  }, []);

  const context = view === 'settings'
    ? `Settings / ${settingsTab}`
    : chat
      ? chat.title
      : 'New session';

  return (
    <div className="titlebar">
      <div className="titlebar-left">
        <div className="brand-mark">
          <svg viewBox="0 0 24 24" fill="none" stroke="#cdd4e0" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 19 12 5l7 14" />
            <path d="M8.4 14.6h7.2" />
          </svg>
        </div>
        <div className="brand-name">AG<em>wargon</em></div>
        <div className="titlebar-sep" />
        <div className="titlebar-context">{context}</div>
      </div>
      <div className="titlebar-spacer" />
      <div className="win-controls">
        <button className="win-btn" onClick={() => void api.win.minimize()} aria-label="Minimise" title="Minimise">
          <Icon name="minus" size={11} />
        </button>
        <button className="win-btn" onClick={() => void api.win.maximize()} aria-label={maximized ? 'Restore' : 'Maximise'} title={maximized ? 'Restore' : 'Maximise'}>
          <Icon name={maximized ? 'restore' : 'square'} size={10} />
        </button>
        <button className="win-btn close" onClick={() => void api.win.close()} aria-label="Close" title="Close">
          <Icon name="x" size={11} />
        </button>
      </div>
    </div>
  );
}
