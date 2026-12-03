// Actualizaciones automáticas de la app instalada (PWA).
// iOS no busca versiones nuevas mientras la app sigue abierta en segundo plano,
// así que lo hacemos nosotros: al abrir, al volver a la app y cada 15 minutos.
// Cuando hay versión nueva se aplica sola, sin interrumpir si estás escribiendo.
import { useSyncExternalStore } from 'react';
import { useUI } from './ui';

declare const __APP_VERSION__: string;
declare const __APP_BUILT_AT__: string;
export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';
export const APP_BUILT_AT = typeof __APP_BUILT_AT__ !== 'undefined' ? __APP_BUILT_AT__ : '';

type Status = 'idle' | 'checking' | 'updating' | 'latest';
let status: Status = 'idle';
const subs = new Set<() => void>();
const setStatus = (s: Status) => { status = s; subs.forEach((f) => f()); };
export const useUpdateStatus = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => status);

let reg: ServiceWorkerRegistration | undefined;
let pending = false;

/** ¿Se puede recargar sin molestar? (sin ventanas abiertas ni escribiendo). */
function safeToReload() {
  if (document.hidden) return true;
  const el = document.activeElement as HTMLElement | null;
  const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
  return !typing && !useUI.getState().sheet;
}

function tryApply() {
  if (!pending) return;
  if (!safeToReload()) return;
  pending = false;
  setStatus('updating');
  const toast = document.createElement('div');
  toast.className = 'update-toast';
  toast.textContent = '✨ Actualizando PIXEL WORKERS…';
  document.body.appendChild(toast);
  setTimeout(() => location.reload(), document.hidden ? 0 : 900);
}

/** Busca una versión nueva ahora. */
export async function checkForUpdates(): Promise<void> {
  if (!reg) return;
  setStatus('checking');
  try { await reg.update(); } catch { /* sin conexión: se reintentará */ }
  setTimeout(() => { if (status === 'checking') setStatus('latest'); }, 2500);
}

export function setupAutoUpdates() {
  // Si ya había una versión instalada y otra nueva toma el control → recargar (cuando no moleste).
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) { pending = true; tryApply(); } });
  void import('virtual:pwa-register').then(({ registerSW }) => {
    registerSW({
      immediate: true,
      onNeedRefresh() { pending = true; tryApply(); },
      onRegisteredSW(_url, r) {
        reg = r;
        setInterval(() => void checkForUpdates(), 15 * 60_000);
      },
    });
  });
  // Al volver a la app (iOS la mantiene en segundo plano): buscar versión nueva.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) tryApply(); // si estabas fuera, aplicar sin esperar
    else void checkForUpdates();
  });
  window.addEventListener('focus', () => void checkForUpdates());
  window.addEventListener('online', () => void checkForUpdates());
  // Si había que esperar (ventana abierta o escribiendo), reintentar cada pocos segundos.
  setInterval(tryApply, 4000);
}
