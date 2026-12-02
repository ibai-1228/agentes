// Configuración de IA de ESTE dispositivo. Las claves de API nunca se suben a la
// base de datos ni se sincronizan: solo viajan del navegador al proveedor elegido.
import { useSyncExternalStore } from 'react';

export type Provider = 'gemini' | 'anthropic';
export type ModelId = 'claude-opus-5-5' | 'claude-sonnet-5-5' | 'claude-haiku-5-5';

export const MODELS: { id: ModelId; label: string; hint: string; inPerM: number; outPerM: number }[] = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (recomendado)', hint: 'La mejor calidad.', inPerM: 4, outPerM: 20 },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', hint: 'Muy bueno y la mitad de caro.', inPerM: 2, outPerM: 10 },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', hint: 'El más rápido y barato.', inPerM: 0.1, outPerM: 0.5 },
];

/** Modelo Gemini por defecto (el de los ejemplos del SDK oficial); se sustituye por el mejor «flash» disponible en tu clave. */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';

interface AiPrefs {
  provider: Provider;
  apiKey: string;       // Anthropic
  model: ModelId;       // Anthropic
  geminiKey: string;
  geminiModel: string;  // detectado automáticamente
  /** ¿Incluye tu clave la búsqueda de Google? (en el plan gratuito suele no estar) */
  geminiSearch: 'unknown' | 'yes' | 'no';
  geminiSearchCheckedAt: number;
  spentUsd: number;
  spentMonth: string;
}
const KEY = 'pw-ai';
const month = () => new Date().toISOString().slice(0, 7);

function load(): AiPrefs {
  let raw: Partial<AiPrefs> = {};
  try { raw = JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { /* */ }
  const m = month();
  return {
    // Quien ya tenía una clave de Anthropic sigue con Claude; si no, Gemini (gratis) por defecto.
    provider: raw.provider ?? ((raw.apiKey ?? '').trim().length > 20 ? 'anthropic' : 'gemini'),
    apiKey: raw.apiKey ?? '', model: raw.model ?? 'claude-opus-5-5',
    geminiKey: raw.geminiKey ?? '', geminiModel: raw.geminiModel ?? DEFAULT_GEMINI_MODEL,
    geminiSearch: raw.geminiSearch ?? 'unknown', geminiSearchCheckedAt: raw.geminiSearchCheckedAt ?? 0,
    spentUsd: raw.spentMonth === m ? raw.spentUsd ?? 0 : 0, spentMonth: m,
  };
}

let prefs = load();
const subs = new Set<() => void>();
function save(next: Partial<AiPrefs>) {
  prefs = { ...prefs, ...next };
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* modo privado */ }
  subs.forEach((f) => f());
}
window.addEventListener('storage', (e) => { if (e.key === KEY) { prefs = load(); subs.forEach((f) => f()); } });

const valid = (k: string) => k.trim().length > 20;

export const aiPrefs = {
  get: () => prefs,
  /** ¿Hay IA activa con el proveedor elegido? */
  hasKey: () => (prefs.provider === 'gemini' ? valid(prefs.geminiKey) : valid(prefs.apiKey)),
  setProvider: (provider: Provider) => save({ provider }),
  setKey: (apiKey: string) => save({ apiKey: apiKey.trim() }),
  setModel: (model: ModelId) => save({ model }),
  setGeminiKey: (geminiKey: string) => save({ geminiKey: geminiKey.trim(), geminiModel: DEFAULT_GEMINI_MODEL, geminiSearch: 'unknown', geminiSearchCheckedAt: 0 }),
  setGeminiSearch: (v: 'yes' | 'no') => save({ geminiSearch: v, geminiSearchCheckedAt: Date.now() }),
  setGeminiModel: (geminiModel: string) => save({ geminiModel }),
  addSpend: (usd: number) => { const m = month(); save({ spentUsd: (prefs.spentMonth === m ? prefs.spentUsd : 0) + usd, spentMonth: m }); },
};

export function useAiPrefs() {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => prefs);
}
