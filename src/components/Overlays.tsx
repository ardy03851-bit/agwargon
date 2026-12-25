import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { Icon } from '../lib/icons';
import { useStore } from '../store/useStore';

/* ------------------------------- boot splash ------------------------------- */

export function BootSplash({ onDone }: { onDone: () => void }) {
  const [gone, setGone] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const ascii = useStore((s) => s.settings?.appearance.asciiEffects ?? true);

  useEffect(() => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      setTimeout(() => { setGone(true); onDone(); }, 240);
    };
    if (!ascii || !window.WebGLMorphAsciiLoader) {
      const t = setTimeout(finish, 420);
      return () => clearTimeout(t);
    }
    let loader: any = null;
    try {
      loader = new window.WebGLMorphAsciiLoader({
        target: stageRef.current || document.body,
        accent: 'silver',
        duration: 2500,
        minDuration: 2000,
        onComplete: finish,
      });
    } catch {
      finish();
    }
    const safety = setTimeout(finish, 6000);
    return () => {
      clearTimeout(safety);
      try { loader?.destroy(); } catch { /* ignore */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (gone) return null;
  return (
    <div className="boot-splash">
      <div className="boot-splash-stage" ref={stageRef} />
      <div className="boot-brand boot-brand-overlay">
        <div className="brand-name">AG<em>wargon</em></div>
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
        inDuration: 340,
        holdDuration: 60,
        outDuration: 340,
        cellSize: 18,
        label: '',
      });
      inst.play({ originX: 0.5, originY: 0.5 });
    } catch { /* ignore */ }
    const t = setTimeout(() => { try { inst?.destroy(); } catch { /* ignore */ } }, 1200);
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
