import { AiError, claudeGenerate, type RunOptions, type RunResult } from './core';
import { aiPrefs } from './settings';

export { AiError, type RunOptions, type RunResult };

/** Claude desde el navegador con la clave de este dispositivo. */
export async function runClaude(o: RunOptions): Promise<RunResult> {
  const { apiKey, model } = aiPrefs.get();
  if (apiKey.trim().length <= 20) throw new AiError('Falta la clave de Anthropic. Añádela en Perfil → Inteligencia artificial.', false);
  try {
    const r = await claudeGenerate({ apiKey, model }, o);
    aiPrefs.addSpend(r.costUsd);
    return r;
  } catch (e) {
    const c = (e as { costUsd?: number }).costUsd;
    if (c) aiPrefs.addSpend(c);
    throw e;
  }
}

/** Comprobación rápida de la clave (coste ≈ 0). */
export async function testConnection(): Promise<string> {
  const r = await runClaude({ system: 'Responde en una sola línea.', prompt: 'Di «Conexión correcta» y nada más.', webSearches: 0, effort: 'low' });
  return r.text;
}
