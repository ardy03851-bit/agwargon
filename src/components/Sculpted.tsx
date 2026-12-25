import { useEffect, useRef } from 'react';
import { cx } from '../lib/api';

/**
 * Thin React mounts for the sculpted WebGL hardware components.
 * Each instance owns its canvas and is destroyed on unmount.
 */

export function SculptedSwitch({
  checked,
  onChange,
  disabled = false,
  label,
  className,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void | Promise<void>;
  disabled?: boolean;
  label?: string;
  className?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const instRef = useRef<any>(null);
  const cbRef = useRef(onChange);
  cbRef.current = onChange;

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !window.WebGLSculptedSwitch) return;
    let inst: any = null;
    try {
      inst = new window.WebGLSculptedSwitch(host, {
        checked,
        ariaLabel: label || 'Toggle',
        onChange: (next: boolean) => { void cbRef.current(next); },
      });
      instRef.current = inst;
    } catch { /* fallback below */ }
    return () => {
      instRef.current = null;
      try { inst?.destroy(); } catch { /* ignore */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const inst = instRef.current;
    if (!inst) return;
    try { inst.setChecked(checked, false); } catch { /* ignore */ }
    try { inst.setDisabled?.(disabled); } catch { /* ignore */ }
  }, [checked, disabled]);

  const unsupported = typeof window !== 'undefined' && !window.WebGLSculptedSwitch;

  return (
    <div
      ref={hostRef}
      className={cx('sculpted-switch', checked && 'is-on', className)}
      title={label}
      data-checked={checked ? 'true' : 'false'}
    >
      {unsupported && (
        <button
          type="button"
          className={cx('toggle-fallback', checked && 'on')}
          aria-pressed={checked}
          disabled={disabled}
          onClick={() => void onChange(!checked)}
        />
      )}
    </div>
  );
}

export function SculptedAvatar({
  size = 34,
  preset = 'core',
  state = 'idle',
  seed: _seed = 0,
  label,
  onClick,
}: {
  size?: number;
  preset?: 'deepseek' | 'core' | 'orbit';
  state?: 'idle' | 'loading' | 'streaming' | 'done' | 'error';
  seed?: number;
  label?: string;
  onClick?: () => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const instRef = useRef<any>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !window.WebGLSculptedAvatar) return;
    let inst: any = null;
    try {
      inst = new window.WebGLSculptedAvatar(host, {
        size,
        preset,
        state,
        cycleOnClick: Boolean(onClick),
      });
      instRef.current = inst;
    } catch { /* ignore */ }
    return () => {
      instRef.current = null;
      try { inst?.destroy(); } catch { /* ignore */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size, preset]);

  useEffect(() => {
    const inst = instRef.current;
    if (!inst) return;
    try { inst.setState(state); } catch { /* ignore */ }
  }, [state]);

  return (
    <div
      ref={hostRef}
      className="sculpted-avatar"
      style={{ width: size, height: size }}
      title={label}
      onClick={onClick}
    />
  );
}

/**
 * Ambient WebGL totem used as a quiet focal point in empty states.
 * Purely decorative, transparent canvas, scales with its container.
 */
export function SculptedTotem({
  shape = 'caliber',
  accent = 'silver',
  size = 96,
  className,
  label,
}: {
  shape?: string;
  accent?: string;
  size?: number;
  className?: string;
  label?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !window.WebGLAmbientTotem) return;
    let totem: any = null;
    try {
      totem = new window.WebGLAmbientTotem(host, { shape, accent, maxDpr: 2 });
    } catch { /* ignore */ }
    return () => { try { totem?.destroy(); } catch { /* ignore */ } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape, accent]);

  return (
    <div
      ref={hostRef}
      className={cx('sculpted-totem', className)}
      style={{ width: size, height: size }}
      role="img"
      aria-label={label || 'Ambient sculpture'}
    />
  );
}
