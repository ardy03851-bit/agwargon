import { useEffect, useState } from 'react';
import { api } from './lib/api';
import { useStore } from './store/useStore';
import { Titlebar } from './components/Titlebar';
import { Sidebar } from './components/Sidebar';
import { Topbar } from './components/Topbar';
import { Hero } from './components/Hero';
import { ChatThread } from './components/ChatThread';
import { Composer } from './components/Composer';
import { Settings } from './components/Settings';
import { ActivityPanel } from './components/ActivityPanel';
import { ApprovalPrompt, AsciiTransition, BootSplash, NotificationHost } from './components/Overlays';
import { Icon } from './lib/icons';

export default function App() {
  const init = useStore((s) => s.init);
  const ready = useStore((s) => s.ready);
  const bootError = useStore((s) => s.bootError);
  const view = useStore((s) => s.view);
  const chat = useStore((s) => s.chat);
  const settings = useStore((s) => s.settings);
  const settingsTab = useStore((s) => s.settingsTab);
  const streaming = useStore((s) => s.streaming);
  const newChat = useStore((s) => s.newChat);
  const stop = useStore((s) => s.stop);
  const [booted, setBooted] = useState(false);
  const [activity, setActivity] = useState(true);

  useEffect(() => { void init(); }, [init]);

  useEffect(() => {
    if (!settings) return;
    setActivity(settings.appearance.showActivity);
  }, [settings?.appearance.showActivity]);

  /* Appearance settings are only real if they reach the document. Density,
     motion and code size live on <html> so plain CSS can respond to them. */
  useEffect(() => {
    const root = document.documentElement;
    if (!settings) return;
    root.dataset.density = settings.appearance.density;
    root.dataset.motion = settings.appearance.motion;
    root.style.setProperty('--code-size', `${settings.appearance.codeFontSize}px`);
  }, [settings?.appearance.density, settings?.appearance.motion, settings?.appearance.codeFontSize, settings]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'n') { e.preventDefault(); newChat(); }
      if (e.key === 'Escape' && streaming.active) stop();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [newChat, stop, streaming.active]);

  if (bootError) {
    return (
      <div className="app">
        <div className="fatal">
          <Icon name="alert" size={28} />
          <h2>AGwargon could not start</h2>
          <pre>{bootError}</pre>
          <button className="btn" onClick={() => location.reload()}>Retry</button>
        </div>
      </div>
    );
  }

  const empty = !chat || chat.messages.length === 0;

  return (
    <div className="app">
      {!booted && <BootSplash onDone={() => setBooted(true)} />}
      <Titlebar />
      <div className="shell">
        <Sidebar />
        <main className="main">
          <Topbar activityOpen={activity} onToggleActivity={() => setActivity((v) => !v)} />
          <div className="view-area">
            <div className="view-scroll">
              {view === 'settings' ? (
                <Settings />
              ) : empty ? (
                <Hero><Composer /></Hero>
              ) : (
                <ChatThread />
              )}
            </div>
            {activity && view === 'chat' && chat && chat.messages.length > 0 && <ActivityPanel />}
          </div>
          {view === 'chat' && !empty && <Composer />}
          <div className="statusbar">
            <span className="sb-item"><i className={ready ? 'sb-dot' : 'sb-dot off'} />{ready ? 'Runtime ready' : 'Booting'}</span>
            <span className="sb-item">{settings?.providers.length ?? 0} providers</span>
            <span className="sb-item">{settings?.mcpServers.length ?? 0} MCP</span>
            <span className="statusbar-spacer" />
            {streaming.active && <span className="sb-item"><i className="sb-dot" />{streaming.label || 'Working'}</span>}
            <span className="sb-item">⌘N new</span>
            <span className="sb-item">esc stop</span>
            <span className="sb-item">v{api.versions.electron}</span>
          </div>
        </main>
      </div>
      <AsciiTransition trigger={view === 'settings' ? 'settings' : chat && chat.messages.length ? `chat:${chat.id}` : 'home'} />
      <NotificationHost />
      <ApprovalPrompt />
    </div>
  );
}
