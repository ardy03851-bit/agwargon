import { useEffect, useRef, type ReactNode } from 'react';
import { Icon, type IconName } from '../lib/icons';
import { useStore } from '../store/useStore';

const SUGGESTIONS: { icon: IconName; label: string; prompt: string }[] = [
  { icon: 'terminal', label: 'Scaffold a project', prompt: 'Scaffold a TypeScript CLI project in my workspace, install deps, and run the tests.' },
  { icon: 'search', label: 'Research the web', prompt: 'Research the best local LLM providers right now and summarise with sources.' },
  { icon: 'layers', label: 'Wire up an MCP server', prompt: 'Help me connect an MCP server and list the tools it exposes.' },
  { icon: 'file', label: 'Audit a folder', prompt: 'Read the files in my workspace and produce a short architecture summary.' },
  { icon: 'bolt', label: 'Build & ship an exe', prompt: 'Bundle this folder into a portable Windows executable and tell me where it is.' },
  { icon: 'globe', label: 'Automate the browser', prompt: 'Open a browser session, search for a supplier in Manchester, and extract the top results.' },
];

export function Hero({ children }: { children?: ReactNode }) {
  const glyphRef = useRef<HTMLDivElement>(null);
  const send = useStore((s) => s.send);
  const tools = useStore((s) => s.toolCatalog) ?? [];
  const loadTools = useStore((s) => s.loadTools);
  const settings = useStore((s) => s.settings);
  const provider = settings?.providers.find((p) => p.id === settings?.activeProviderId);
  const model = provider?.models.find((m) => m.id === settings?.activeModelId);

  useEffect(() => {
    if (!tools.length) void loadTools();
  }, [tools.length, loadTools]);

  useEffect(() => {
    const host = glyphRef.current;
    if (!host || !window.WebGLAmbientTotem) return;
    let totem: any = null;
    try {
      totem = new window.WebGLAmbientTotem(host, { shape: 'caliber', accent: 'silver', maxDpr: 2 });
    } catch {
      return;
    }
    return () => { try { totem?.destroy(); } catch { /* ignore */ } };
  }, []);

  return (
    <div className="hero">
      <div className="hero-grid" />
      <div className="hero-inner">
        <div className="hero-glyph" ref={glyphRef} />
        <div className="hero-eyebrow">Agent Grind · Wargon</div>
        <h1 className="hero-title">
          <span className="grad">What should AGwargon grind on?</span>
        </h1>
        <p className="hero-sub">One agent. Every provider. Every tool. It plans, calls tools and ships.</p>

        <div className="hero-suggestions">
          {SUGGESTIONS.map((s, i) => (
            <button
              key={s.label}
              className="suggest"
              style={{ animationDelay: `${60 + i * 45}ms` }}
              onClick={() => void send(s.prompt)}
            >
              <Icon name={s.icon} size={11} />
              {s.label}
            </button>
          ))}
        </div>

        {children && <div className="hero-composer">{children}</div>}

        <div className="hero-meta">
          <span><b>{tools.length || 183}</b> tools</span>
          <i className="sep" />
          <span><b>{settings?.providers.length ?? 0}</b> providers</span>
          <i className="sep" />
          <span><b>{model?.label || 'no model'}</b></span>
          <i className="sep" />
          <span>{settings?.thoughtLevel ?? 'medium'} thought</span>
        </div>
      </div>
    </div>
  );
}
