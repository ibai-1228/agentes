import { useSyncExternalStore } from 'react';

export type Layout = 'desktop' | 'mobile';
export interface Device { layout: Layout; touch: boolean; portrait: boolean; width: number; tablet: boolean }

/**
 * Decide la EXPERIENCIA (no solo el tamaño):
 *  - ≥1024 px de ancho → escritorio (menú lateral + mapa + panel de actividad),
 *    también tablets en horizontal, con objetivos táctiles grandes si es táctil.
 *  - <1024 px → móvil (barra inferior, habitaciones deslizables, hojas inferiores).
 */
function read(): Device {
  const width = window.innerWidth;
  const touch = window.matchMedia('(pointer: coarse)').matches;
  const portrait = window.innerHeight >= width;
  return { layout: width >= 1024 ? 'desktop' : 'mobile', touch, portrait, width, tablet: touch && Math.min(width, window.innerHeight) >= 600 };
}

let cache = read();
const subs = new Set<() => void>();
function onChange() {
  const next = read();
  if (next.layout !== cache.layout || next.touch !== cache.touch || next.portrait !== cache.portrait || next.tablet !== cache.tablet || Math.abs(next.width - cache.width) > 40) {
    cache = next;
    subs.forEach((f) => f());
  }
}
window.addEventListener('resize', onChange);
window.matchMedia('(pointer: coarse)').addEventListener?.('change', onChange);

export function useDevice(): Device {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => cache);
}
