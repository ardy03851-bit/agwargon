import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { Icon } from '../lib/icons';
import { useStore } from '../store/useStore';

/* ------------------------------- boot splash ------------------------------- */

export function BootSplash({ onDone }: { onDone: () => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [gone, setGone] = useState(false);
  const ascii = useStore((s) => s.settings?.appearance.asciiEffects ?? true);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) { onDone(); setGone(true); return; }
    if (!ascii || !window.WebGLAsciiOrbLoader) {
      const t = setTimeout(() => { setGone(true); onDone(); }, 260);
      return () => clearTimeout(t);
    }
    let loader: any = null;
    try {
      loader = new window.WebGLAsciiOrbLoader({
        target: host,
        accent: 'silver',
        duration: 2300,
        minDuration: 1700,
        phases: ['INITIALIZING CORE', 'MOUNTING AGENT RUNTIME', 'CALIBRATING OPTICS', 'READY'],
        onComplete: () => {
          setTimeout(() => { setGone(true); onDone(); }, 260);
        },
      });
    } catch {
      setGone(true);
      onDone();
    }
    return () => { try { loader?.destroy(); } catch { /* ignore */ } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (gone) return null;
  return (
    <div className="boot-splash">
      <div className="boot-host" ref={hostRef} />
      <div className="boot-phases">initialising agent runtime</div>
      <div className="boot-brand">
        <div className="brand-name" style={{ fontSize: 13 }}>AG<em>wargon</em></div>
        <div className="boot-sub">Agent Grind · local agentic workspace</div>
      </div>
    </div>
  );
}

/* ----------------------------- ascii transition ---------------------------- */

export function AsciiTransition({ trigger }: { trigger: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const enabled = useStore.getState().settings?.appearance.asciiEffects ?? true;
    if (!enabled || !window.WebGLAsciiTransition) return;
    const el = ref.current;
    if (!el) return;
    let inst: any = null;
    try {
      inst = new window.WebGLAsciiTransition({
        mode: 'diagonal',
        accent: 'silver',
        inDuration: 620,
        holdDuration: 190,
        outDuration: 620,
        cellSize: 15,
        label: 'SYNCING VIEW',
      });
      inst.play({ originX: 0.7, originY: 0.3 });
    } catch { /* ignore */ }
    const t = setTimeout(() => { try { inst?.destroy(); } catch { /* ignore */ } }, 1800);
    return () => { clearTimeout(t); try { inst?.destroy(); } catch { /* ignore */ } };
  }, [trigger]);

  return <div ref={ref} />;
}

/* ------------------------------- notifications ----------------------------- */

function ToastItem({ id, variant, title, message }: { id: string; variant: 'info' | 'success' | 'error'; title: string; message: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const dismiss = useStore((s) => s.dismissToast);

  useEffect(() => {
    const host = ref.current;
    if (!host || !window.WebGLSculptedNotification) return;
    let inst: any = null;
    try {
      inst = new window.WebGLSculptedNotification(host, {
        variant,
        title,
        message,
        duration: 5200,
        actionLabel: 'Dismiss',
        onAction: () => dismiss(id),
        onDismiss: () => dismiss(id),
      });
    } catch { /* ignore */ }
    return () => { try { inst?.destroy(); } catch { /* ignore */ } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div className="toast-item" ref={ref} />;
}

export function NotificationHost() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="toast-host">
      {toasts.slice(-4).map((t) => <ToastItem key={t.id} {...t} />)}
    </div>
  );
}

/* -------------------------------- approvals ------------------------------- */

export function ApprovalPrompt() {
  const approval = useStore((s) => s.pendingApproval);
  const approve = useStore((s) => s.approve);
  if (!approval) return null;
  return (
    <div className="modal-scrim" style={{ zIndex: 180 }}>
      <div className="modal" style={{ maxWidth: 520 }}>
        <div className="modal-head">
          <div className="modal-title">Approve tool call</div>
          <span className="tag" style={{ color: 'var(--amber)' }}>{approval.risk}</span>
        </div>
        <div className="modal-body">
          <div className="notice amber"><Icon name="shield" size={14} />The agent wants to run a {approval.risk} tool. Review the arguments before continuing.</div>
          <div>
            <div className="settings-row-title" style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>{approval.name}</div>
            <pre className="tool-pre" style={{ marginTop: 8 }}>{JSON.stringify(approval.args, null, 2)}</pre>
          </div>
        </div>
        <div className="modal-foot">
          <button className="btn btn-ghost" onClick={() => void approve(false)}>Deny</button>
          <button className="btn btn-primary" onClick={() => void approve(true)}>Approve</button>
        </div>
      </div>
    </div>
  );
}
