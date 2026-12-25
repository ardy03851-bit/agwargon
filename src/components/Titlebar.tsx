import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { Icon } from '../lib/icons';
import { useStore } from '../store/useStore';

export function Titlebar() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    void api.win.isMaximized().then(setMaximized).catch(() => null);
    const off = api.win.onMaximized(setMaximized);
    return off;
  }, []);

  return (
    <div className="titlebar">
      <div className="titlebar-left" />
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
