import { useEffect, useRef, useState } from 'react';
import { THOUGHT_LEVELS, SUPER_MODE } from '../../shared/presets';
import type { ThoughtLevelId } from '../../shared/types';
import { Icon } from '../lib/icons';
import { cx } from '../lib/api';
import { useStore } from '../store/useStore';

const LEVEL_CSS = `
.agw-pb{position:relative;width:100%}
.agw-pb .wspb-wrap{padding:0 18px 22px 10px}
.agw-pb[data-level="instant"] .wspb-model-dot{background:#7fd1e6!important}
.agw-pb[data-level="low"] .wspb-model-dot{background:#86c9a8!important}
.agw-pb[data-level="medium"] .wspb-model-dot{background:#a9c07a!important}
.agw-pb[data-level="high"] .wspb-model-dot{background:#d7a75b!important}
.agw-pb[data-level="ultra"] .wspb-model-dot{background:#d97f8c!important}
.agw-pb[data-level="super"] .wspb-model-dot{background:#b8a2ff!important}
.agw-pb .wspb-dropdown .wspb-opt-dot{opacity:.8}
.agw-pb .wspb-dropdown button:nth-of-type(1) .wspb-opt-dot{background:#7fd1e6}
.agw-pb .wspb-dropdown button:nth-of-type(2) .wspb-opt-dot{background:#86c9a8}
.agw-pb .wspb-dropdown button:nth-of-type(3) .wspb-opt-dot{background:#a9c07a}
.agw-pb .wspb-dropdown button:nth-of-type(4) .wspb-opt-dot{background:#d7a75b}
.agw-pb .wspb-dropdown button:nth-of-type(5) .wspb-opt-dot{background:#d97f8c}
.agw-pb .wspb-dropdown button:nth-of-type(6) .wspb-opt-dot{background:#b8a2ff}
.agw-pb .wspb-dropdown button:nth-of-type(1) .wspb-opt-text{color:#a9dcea}
.agw-pb .wspb-dropdown button:nth-of-type(2) .wspb-opt-text{color:#a9dcc0}
.agw-pb .wspb-dropdown button:nth-of-type(3) .wspb-opt-text{color:#c3d4a2}
.agw-pb .wspb-dropdown button:nth-of-type(4) .wspb-opt-text{color:#e0bd86}
.agw-pb .wspb-dropdown button:nth-of-type(5) .wspb-opt-text{color:#e5a5ae}
.agw-pb .wspb-dropdown button:nth-of-type(6) .wspb-opt-text{color:#cabaff}
`;

const MODELS = THOUGHT_LEVELS.map((l) => ({ id: l.id, name: l.label, meta: l.budget ? `${l.budget >= 1000 ? `${Math.round(l.budget / 1000)}k` : l.budget}` : '0' }));

export function Composer({ compact = false }: { compact?: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<any>(null);
  const level = useStore((s) => s.settings?.thoughtLevel ?? 'medium');
  const superMode = useStore((s) => s.settings?.superMode ?? false);
  const streaming = useStore((s) => s.streaming);
  const send = useStore((s) => s.send);
  const stop = useStore((s) => s.stop);
  const setThoughtLevel = useStore((s) => s.setThoughtLevel);
  const toggleSuper = useStore((s) => s.toggleSuper);

  useEffect(() => {
    if (!hostRef.current || !window.WebGLStrokePromptBar) return;
    if (!document.getElementById('agw-pb-styles')) {
      const style = document.createElement('style');
      style.id = 'agw-pb-styles';
      style.textContent = LEVEL_CSS;
      document.head.appendChild(style);
    }
    const bar = new window.WebGLStrokePromptBar(hostRef.current, {
      placeholder: 'Ask AGwargon anything — it can use tools',
      models: MODELS,
      initialModel: useStore.getState().settings?.thoughtLevel ?? 'medium',
      onSubmit: (value: string) => { void send(value); },
      onModelChange: (model: { id: string }) => { void setThoughtLevel(model.id as ThoughtLevelId); },
    });
    barRef.current = bar;
    return () => {
      try { bar.destroy(); } catch { /* ignore */ }
      barRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const bar = barRef.current;
    if (bar?.setModel) bar.setModel(level, false);
    hostRef.current?.setAttribute('data-level', level);
  }, [level]);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    if (streaming.active) bar.closeDropdown?.();
  }, [streaming.active]);

  const [, tick] = useState(0);
  useEffect(() => {
    if (streaming.cooldownUntil <= Date.now()) return;
    const timer = setInterval(() => tick((n) => n + 1), 400);
    return () => clearInterval(timer);
  }, [streaming.cooldownUntil]);

  const cooldownLeft = streaming.cooldownUntil > Date.now()
    ? Math.ceil((streaming.cooldownUntil - Date.now()) / 1000)
    : 0;

  return (
    <div className={cx('composer-dock', compact && 'compact')}>
      {superMode && (
        <div className="mode-banner">
          <Icon name="bolt" size={12} />
          <span>{SUPER_MODE.name}</span>
          <span className="mb-sub">multi-pass overdrive · {SUPER_MODE.passes.join(' → ')}</span>
        </div>
      )}

      {cooldownLeft > 0 && (
        <div className="cooldown">
          <span className="cd-ring" style={{ ['--cd' as any]: `${cooldownLeft}s` }} />
          <span>Pausing for the model cooldown · continuing automatically in {cooldownLeft}s</span>
        </div>
      )}

      <div className="composer-inner">
        <div className="composer-tools">
          <button
            className={cx('composer-tool', superMode && 'is-on')}
            onClick={() => void toggleSuper()}
            title="Toggle SUPER ULTRA AI THING"
            style={superMode ? { color: SUPER_MODE.accent, borderColor: 'rgba(184,162,255,.4)', background: 'rgba(184,162,255,.1)' } : undefined}
          >
            <Icon name="bolt" size={12} />
            SUPER
          </button>
          <span className="composer-hint">
            {THOUGHT_LEVELS.find((l) => l.id === level)?.description}
          </span>
        </div>

        <div className="agw-pb" ref={hostRef} data-level={level} />

        {streaming.active && (
          <button className="stop-pill" onClick={() => stop()}>
            <Icon name="stop" size={11} />
            Stop
          </button>
        )}
      </div>
    </div>
  );
}
