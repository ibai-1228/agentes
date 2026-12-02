// Configuración de IA de ESTE dispositivo. La clave de API nunca se sube a la
// base de datos ni se sincroniza: solo viaja del navegador a api.anthropic.com.
import { useSyncExternalStore } from 'react';

export type ModelId = 'claude-opus-5-5' | 'claude-sonnet-5-5' | 'claude-haiku-5-5';

export const MODELS: { id: ModelId; label: string; hint: string; inPerM: number; outPerM: number }[] = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (recomendado)', hint: 'La mejor calidad.', inPerM: 4, outPerM: 20 },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', hint: 'Muy bueno y la mitad de caro.', inPerM: 2, outPerM: 10 },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', hint: 'El más rápido y barato.', inPerM: 0.1, outPerM: 0.5 },
];

interface AiPrefs { apiKey: string; model: ModelId; spentUsd: number; spentMonth: string }
const KEY = 'pw-ai';
const month = () => new Date().toISOString().slice(0, 7);

function load(): AiPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<AiPrefs>;
    const m = month();
    return {
      apiKey: raw.apiKey ?? '', model: raw.model ?? 'claude-opus-5-5',
      spentUsd: raw.spentMonth === m ? raw.spentUsd ?? 0 : 0, spentMonth: m,
    };
  } catch {
    return { apiKey: '', model: 'claude-opus-5-5', spentUsd: 0, spentMonth: month() };
  }
}

let prefs = load();
const subs = new Set<() => void>();
function save(next: Partial<AiPrefs>) {
  prefs = { ...prefs, ...next };
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* modo privado */ }
  subs.forEach((f) => f());
}
window.addEventListener('storage', (e) => { if (e.key === KEY) { prefs = load(); subs.forEach((f) => f()); } });

export const aiPrefs = {
  get: () => prefs,
  hasKey: () => prefs.apiKey.trim().length > 20,
  setKey: (apiKey: string) => save({ apiKey: apiKey.trim() }),
  setModel: (model: ModelId) => save({ model }),
  addSpend: (usd: number) => { const m = month(); save({ spentUsd: (prefs.spentMonth === m ? prefs.spentUsd : 0) + usd, spentMonth: m }); },
};

export function useAiPrefs() {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => prefs);
}
