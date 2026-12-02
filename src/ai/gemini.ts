import { AiError, geminiGenerate, resetGeminiModels, type RunOptions, type RunResult } from './core';
import { aiPrefs } from './settings';

const SEARCH_RECHECK_MS = 24 * 3_600_000;

/** Gemini desde el navegador con la clave gratuita de este dispositivo. */
export async function runGemini(o: RunOptions): Promise<RunResult> {
  const p = aiPrefs.get();
  if (p.geminiKey.trim().length <= 20) throw new AiError('Falta la clave de Gemini. Añádela en Perfil → Inteligencia artificial.', false);
  const r = await geminiGenerate({
    apiKey: p.geminiKey, preferredModel: p.geminiModel,
    searchKnownOff: p.geminiSearch === 'no' && Date.now() - p.geminiSearchCheckedAt < SEARCH_RECHECK_MS,
  }, o);
  if (r.model !== p.geminiModel) aiPrefs.setGeminiModel(r.model);
  if (r.searchAvailable !== null) aiPrefs.setGeminiSearch(r.searchAvailable ? 'yes' : 'no');
  return r;
}

/** Comprueba la clave (elige automáticamente un modelo que funcione). */
export async function testGemini(): Promise<string> {
  resetGeminiModels();
  const r = await runGemini({ system: 'Responde en una sola línea.', prompt: 'Di «Conexión correcta» y nada más.', webSearches: 0, effort: 'low' });
  return r.text;
}
