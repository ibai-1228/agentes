import type { GoogleGenAI } from '@google/genai';
import { AiError, type RunOptions, type RunResult } from './claude';
import { DEFAULT_GEMINI_MODEL, aiPrefs } from './settings';

let sdk: Promise<typeof import('@google/genai')> | null = null;
/** El SDK de Google solo se descarga cuando hay que ejecutar un agente con Gemini. */
const loadSdk = () => (sdk ??= import('@google/genai'));

/** Elige el mejor modelo «flash» estable que ofrece tu clave (tiene nivel gratuito). */
async function pickModel(ai: GoogleGenAI): Promise<string> {
  const found: { id: string; v: number }[] = [];
  const pager = await ai.models.list();
  for await (const m of pager) {
    const id = (m.name ?? '').replace(/^models\//, '');
    const match = /^gemini-(\d+(?:\.\d+)?)-flash$/.exec(id); // sin -lite, -preview, -image, -tts…
    if (match && (m.supportedActions ?? ['generateContent']).includes('generateContent')) found.push({ id, v: parseFloat(match[1]) });
  }
  found.sort((a, b) => b.v - a.v);
  return found[0]?.id ?? DEFAULT_GEMINI_MODEL;
}

/**
 * Ejecuta un agente con Google Gemini desde el navegador, con la clave gratuita
 * del usuario (Google AI Studio). La búsqueda web usa Google Search.
 */
export async function runGemini(o: RunOptions): Promise<RunResult> {
  const { geminiKey } = aiPrefs.get();
  if (geminiKey.trim().length <= 20) throw new AiError('Falta la clave de Gemini. Añádela en Perfil → Inteligencia artificial.', false);
  const { GoogleGenAI, ApiError } = await loadSdk();
  const ai = new GoogleGenAI({ apiKey: geminiKey, apiVersion: 'v1beta' });

  const call = (model: string) => ai.models.generateContent({
    model,
    contents: o.prompt,
    config: {
      systemInstruction: o.system,
      maxOutputTokens: 16000,
      ...(o.webSearches > 0 ? { tools: [{ googleSearch: {} }] } : {}),
      ...(o.signal ? { abortSignal: o.signal } : {}),
    },
  });

  let model = aiPrefs.get().geminiModel || DEFAULT_GEMINI_MODEL;
  try {
    let res;
    try {
      res = await call(model);
    } catch (e) {
      // Modelo retirado o no disponible en tu clave: detectar el mejor disponible y reintentar una vez.
      if (e instanceof ApiError && e.status === 404) {
        model = await pickModel(ai);
        aiPrefs.setGeminiModel(model);
        res = await call(model);
      } else throw e;
    }
    const cand = res.candidates?.[0];
    if (cand?.finishReason === 'SAFETY' || cand?.finishReason === 'PROHIBITED_CONTENT' || res.promptFeedback?.blockReason) {
      throw new AiError('Gemini no ha podido completar esta tarea por sus filtros de seguridad. Prueba a reformularla.', false);
    }
    const text = (res.text ?? '').trim();
    if (!text) throw new AiError('Gemini no devolvió contenido. Se reintentará.', true);
    const sources = new Map<string, string>();
    for (const c of cand?.groundingMetadata?.groundingChunks ?? []) {
      if (c.web?.uri) sources.set(c.web.uri, c.web.title || c.web.domain || 'Fuente');
    }
    return { text, sources: [...sources].map(([url, title]) => ({ url, title })), costUsd: 0, model };
  } catch (e) {
    if (e instanceof AiError) throw e;
    if (e instanceof ApiError) {
      const msg = e.message.toLowerCase();
      if (e.status === 400 && msg.includes('api key')) throw new AiError('La clave de Gemini no es válida. Revísala en Perfil.', false);
      if (e.status === 401 || e.status === 403) throw new AiError('Tu clave de Gemini no tiene permiso. Crea una nueva en aistudio.google.com.', false);
      if (e.status === 429) throw new AiError('Has llegado al límite gratuito de Gemini por ahora. Se reintentará más tarde.', true);
      if (e.status >= 500) throw new AiError(`Gemini no está disponible ahora (${e.status}). Se reintentará.`, true);
      throw new AiError(`Petición rechazada por Gemini: ${e.message.slice(0, 200)}`, false);
    }
    if (!navigator.onLine || /fetch|network/i.test((e as Error).message)) throw new AiError('Sin conexión con Gemini. Se reintentará cuando vuelva la red.', true);
    throw new AiError((e as Error).message || 'Error desconocido', true);
  }
}

/** Comprueba la clave y detecta el mejor modelo gratuito disponible. */
export async function testGemini(): Promise<string> {
  const { GoogleGenAI } = await loadSdk();
  const ai = new GoogleGenAI({ apiKey: aiPrefs.get().geminiKey, apiVersion: 'v1beta' });
  try { aiPrefs.setGeminiModel(await pickModel(ai)); } catch { /* si falla el listado, se usa el modelo por defecto */ }
  const r = await runGemini({ system: 'Responde en una sola línea.', prompt: 'Di «Conexión correcta» y nada más.', webSearches: 0, effort: 'low' });
  return r.text;
}
