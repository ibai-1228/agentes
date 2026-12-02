declare const __NATIVE_SHELL__: boolean;

type CapWindow = Window & {
  Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  __TAURI_INTERNALS__?: unknown;
};
const w = (typeof window !== 'undefined' ? window : {}) as CapWindow;

export const isCapacitor = Boolean(w.Capacitor?.isNativePlatform?.());
export const isTauri = Boolean(w.__TAURI_INTERNALS__);
export const isNative = __NATIVE_SHELL__ || isCapacitor || isTauri;

export const platformName: string = isTauri
  ? 'Escritorio (Tauri)'
  : isCapacitor
    ? (w.Capacitor?.getPlatform?.() === 'ios' ? 'iOS' : 'Android')
    : isStandalone() ? 'PWA instalada' : 'Navegador';

export function isStandalone() {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
}

export const isIOS = typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
