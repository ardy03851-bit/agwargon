import { useMemo, useState } from 'react';
import type { ToolCallRecord } from '../../shared/types';
import { copyText, cx } from '../lib/api';
import { Icon, type IconName } from '../lib/icons';

export function ToolCallCard({ call }: { call: ToolCallRecord }) {
  const [open, setOpen] = useState(false);
  const status = call.status;
  const label = status === 'running' ? 'running'
    : status === 'error' ? 'failed'
      : status === 'denied' ? 'denied'
        : status === 'pending' ? 'queued'
          : 'done';
  const icon: IconName = status === 'error' ? 'alert' : status === 'denied' ? 'shield' : status === 'running' ? 'loader' : status === 'pending' ? 'clock' : 'wrench';
  const summary = useMemo(() => {
    const entries = Object.entries(call.args || {});
    if (!entries.length) return '';
    return entries
      .map(([k, v]) => {
        const text = typeof v === 'string' ? v : JSON.stringify(v);
        return `${k}: ${text && text.length > 46 ? `${text.slice(0, 46)}…` : text}`;
      })
      .join(' · ');
  }, [call.args]);

  return (
    <div className={cx('tool-card', status, open && 'open')}>
      <button className="tool-head" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="tool-icon">
          <Icon name={icon} size={11} />
        </span>
        <span className="tool-name">{call.name}</span>
        {status === 'running' && <span className="tool-spinner" />}
        <span className="tool-status">{label}</span>
        {call.durationMs != null && <span className="tool-dur">{(call.durationMs / 1000).toFixed(1)}s</span>}
        <Icon name="chevron" size={11} className={cx('tool-chev', open && 'open')} />
      </button>
      {summary && <div className="tool-arg-summary">{summary}</div>}
      {open && (
        <div className="tool-detail">
          <div className="tool-section-label">Arguments</div>
          <pre className="tool-pre">{JSON.stringify(call.args || {}, null, 2)}</pre>
          {call.result && (
            <>
              <div className="tool-section-label">Result</div>
              <pre className="tool-pre">{call.result.length > 4000 ? `${call.result.slice(0, 4000)}\n…truncated` : call.result}</pre>
            </>
          )}
          {call.error && (
            <>
              <div className="tool-section-label">Error</div>
              <pre className="tool-pre">{call.error}</pre>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function ToolList({ calls }: { calls: ToolCallRecord[] }) {
  if (!calls.length) return null;
  return (
    <div className="tool-list">
      {calls.map((c) => <ToolCallCard key={c.id} call={c} />)}
    </div>
  );
}

export function ThinkingPanel({ text, live, durationMs }: { text: string; live?: boolean; durationMs?: number }) {
  const [open, setOpen] = useState(false);
  const expanded = live || open;
  if (!text && !live) return null;
  return (
    <div className={cx('think-panel', live && 'is-live')}>
      <button className="think-head" onClick={() => setOpen((v) => !v)}>
        <Icon name="brain" size={12} />
        <span className="think-label">{live ? 'Thinking' : 'Thought process'}</span>
        {live && <span className="thinking-dots"><i /><i /><i /></span>}
        {durationMs != null && <span className="think-dur">{(durationMs / 1000).toFixed(1)}s</span>}
        <Icon name="chevron" size={11} className={cx('tool-chev', expanded && 'open')} style={{ marginLeft: 'auto' }} />
      </button>
      {expanded && <div className="think-body">{text || 'Reasoning stream starting…'}</div>}
    </div>
  );
}

export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="msg-act"
      title="Copy"
      onClick={async () => {
        await copyText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1200);
      }}
    >
      <Icon name={done ? 'check' : 'copy'} size={12} />
    </button>
  );
}
