import type { RunResult } from './core';

/** Texto final que se guarda como resultado (con fuentes y coste), igual en app y servidor. */
export function formatResult(res: RunResult) {
  const sources = res.sources.length
    ? `\n\n---\n**Fuentes**\n${res.sources.slice(0, 12).map((x) => `- [${x.title.replace(/[[\]]/g, '')}](${x.url})`).join('\n')}`
    : '';
  const footer = res.model.startsWith('gemini')
    ? `\n\n_Hecho con ${res.model} (gratis)_`
    : `\n\n_Coste aproximado: ${res.costUsd.toLocaleString('es-ES', { style: 'currency', currency: 'USD', maximumFractionDigits: 3 })}_`;
  return res.text + sources + footer;
}
