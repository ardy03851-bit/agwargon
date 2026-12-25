import { useEffect, useRef } from 'react';
import { clockTime, cx } from '../lib/api';
import { Icon, type IconName } from '../lib/icons';
import { useStore } from '../store/useStore';
import { SculptedTotem } from './Sculpted';

const ICON_BY_KIND: Record<string, IconName> = {
  thinking: 'brain', text: 'chat', tool: 'wrench', cooldown: 'clock', error: 'alert', super: 'bolt', plan: 'layers',
};

export function ActivityPanel() {
  const chat = useStore((s) => s.chat);
  const streaming = useStore((s) => s.streaming);
  const ref = useRef<HTMLDivElement>(null);

  const steps = chat?.messages.flatMap((m) => m.steps || []) ?? [];

  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [steps.length, streaming.label]);

  return (
    <aside className="activity-panel">
      <div className="activity-head">
        <span className="activity-title">Activity</span>
        {streaming.active && <span className="thinking-dots" style={{ marginLeft: 'auto' }}><i /><i /><i /></span>}
      </div>
      <div className="activity-body" ref={ref}>
        {steps.length === 0 && !streaming.active && (
          <div className="activity-empty">
            <Icon name="activity" size={26} />
            <div>No activity yet. Every thought, tool call and result will stream here.</div>
          </div>
        )}
        {steps.length === 0 && streaming.active && (
          <div className="activity-empty">Warming up…</div>
        )}
        {steps.map((step) => (
          <div key={step.id} className="step-row">
            <span className={cx('step-icon', step.status === 'error' && 'err')}>
              <Icon name={ICON_BY_KIND[step.kind] || 'info'} size={11} />
            </span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="step-label">{step.label}</div>
              {step.detail && <div className="step-detail">{step.detail.length > 220 ? `${step.detail.slice(0, 220)}…` : step.detail}</div>}
            </div>
            <span className="step-time">{clockTime(step.at)}</span>
          </div>
        ))}
        {streaming.active && streaming.label && (
          <div className="step-row">
            <span className="step-icon"><span className="tool-spinner" /></span>
            <div style={{ flex: 1 }}><div className="step-label">{streaming.label}</div></div>
          </div>
        )}
      </div>
    </aside>
  );
}
