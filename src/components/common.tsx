import { useEffect, useRef, type ReactNode } from 'react';
import { useStore } from '../data/store';
import type { Worker } from '../data/types';
import { avatarURL } from '../engine/sprites';
import { useDevice } from '../hooks/useDevice';
import { ui, useUI } from '../ui';
import { Icon } from './Icon';

export function Avatar({ worker, size = 40, status }: { worker: Worker; size?: number; status?: 'working' | 'queued' | 'idle' }) {
  return (
    <span className={`avatar ${status ?? ''}`} style={{ width: size, height: size }}>
      <img src={avatarURL(worker)} alt="" width={size * 0.8} height={size * 0.87} draggable={false} />
      {status && <i className="dot" aria-label={status === 'working' ? 'Trabajando' : status === 'queued' ? 'Con tareas en cola' : 'Libre'} />}
    </span>
  );
}

const SYNC_TEXT = {
  local: 'Solo este dispositivo', connecting: 'Sincronizando…', synced: 'Sincronizado', offline: 'Sin conexión', error: 'Error de sincronización',
} as const;

export function SyncBadge({ compact }: { compact?: boolean }) {
  const sync = useStore((s) => s.sync);
  const pending = useStore((s) => s.pending);
  const text = SYNC_TEXT[sync] + (pending && sync !== 'local' ? ` · ${pending} en cola` : '');
  return (
    <span className={`sync-badge sync-${sync}`} title={text} role="status">
      <i />{!compact && <span>{text}</span>}
    </span>
  );
}

/** Hoja inferior en móvil / ventana modal en escritorio. */
export function Sheet({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const { layout } = useDevice();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    ref.current?.focus();
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  // deslizar hacia abajo para cerrar (móvil)
  const drag = useRef<{ y: number; dy: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => { drag.current = { y: e.touches[0].clientY, dy: 0 }; };
  const onTouchMove = (e: React.TouchEvent) => {
    if (!drag.current || !ref.current) return;
    drag.current.dy = Math.max(0, e.touches[0].clientY - drag.current.y);
    ref.current.style.transform = `translateY(${drag.current.dy}px)`;
  };
  const onTouchEnd = () => {
    if (!ref.current || !drag.current) return;
    if (drag.current.dy > 90) onClose(); else ref.current.style.transform = '';
    drag.current = null;
  };

  return (
    <div className={`sheet-backdrop ${layout}`} onClick={onClose}>
      <div ref={ref} className={`sheet ${layout} ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}
        onClick={(e) => e.stopPropagation()}>
        <header className="sheet-head" onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
          {layout === 'mobile' && <span className="grabber" aria-hidden />}
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Cerrar"><Icon name="close" /></button>
        </header>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function Toast() {
  const toast = useUI((s) => s.toast);
  return <div className={`toast ${toast ? 'show' : ''}`} role="status" aria-live="polite">{toast}</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export function Stat({ label, value, tone }: { label: string; value: number | string; tone?: string }) {
  return <div className={`stat ${tone ?? ''}`}><b>{value}</b><span>{label}</span></div>;
}

export const closeSheet = () => ui.closeSheet();
