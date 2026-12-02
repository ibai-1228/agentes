import type { GoogleGenAI } from '@google/genai';
import { AiError, type RunOptions, type RunResult } from './claude';
import { DEFAULT_GEMINI_MODEL, aiPrefs } from './settings';

let sdk: Promise<typeof import('@google/genai')> | null = null;
/** El SDK de Google solo se descarga cuando hay que ejecutar un agente con Gemini. */
const loadSdk = () => (sdk ??= import('@google/genai'));

/** Modelos de reserva conocidos (el plan gratuito a veces satura los más nuevos). */
const FALLBACKS = ['gemini-2.5-flash', 'gemini-flash-latest'];
const SEARCH_RECHECK_MS = 24 * 3_600_000;

let modelList: string[] | null = null;

/** Modelos «flash» estables de tu clave, del más nuevo al más antiguo. */
async function flashModels(ai: GoogleGenAI): Promise<string[]> {
  if (modelList) return modelList;
  const found: { id: string; v: number }[] = [];
  try {
    const pager = await ai.models.list();
    for await (const m of pager) {
      const id = (m.name ?? '').replace(/^models\//, '');
      const match = /^gemini-(\d+(?:\.\d+)?)-flash$/.exec(id); // sin -lite, -preview, -image, -tts…
      if (match && (m.supportedActions ?? ['generateContent']).includes('generateContent')) found.push({ id, v: parseFloat(match[1]) });
    }
  } catch { /* sin listado: usar los conocidos */ }
  found.sort((a, b) => b.v - a.v);
  const ids = found.map((f) => f.id);
  modelList = [...new Set([...(ids.length ? ids : [DEFAULT_GEMINI_MODEL]), ...FALLBACKS])];
  return modelList;
}

function isQuota(e: unknown, ApiError: typeof import('@google/genai').ApiError) {
  return e instanceof ApiError && e.status === 429;
}

/**
 * Ejecuta un agente con Google Gemini desde el navegador, con la clave gratuita
 * del usuario (Google AI Studio).
 *  - Si un modelo está saturado (503) o no existe (404), prueba el siguiente.
 *  - La búsqueda de Google no está incluida en muchas claves gratuitas: si la
 *    petición con búsqueda da «cuota agotada», repite sin búsqueda, lo recuerda
 *    24 h y avisa en el resultado.
 */
export async function runGemini(o: RunOptions): Promise<RunResult> {
  const prefs = aiPrefs.get();
  if (prefs.geminiKey.trim().length <= 20) throw new AiError('Falta la clave de Gemini. Añádela en Perfil → Inteligencia artificial.', false);
  const { GoogleGenAI, ApiError } = await loadSdk();
  const ai = new GoogleGenAI({ apiKey: prefs.geminiKey, apiVersion: 'v1beta' });

  const searchKnownOff = prefs.geminiSearch === 'no' && Date.now() - prefs.geminiSearchCheckedAt < SEARCH_RECHECK_MS;
  let useSearch = o.webSearches > 0 && !searchKnownOff;
  let searchDropped = o.webSearches > 0 && !useSearch;

  const noSearchNote = '\n\nIMPORTANTE: en esta ejecución NO tienes acceso a internet. No inventes empresas, webs, datos ni noticias: si la tarea los necesita, dilo claramente y da en su lugar los pasos, búsquedas y fuentes concretas que el usuario puede consultar.';
  const call = (model: string, search: boolean) => ai.models.generateContent({
    model,
    contents: search || o.webSearches === 0 ? o.prompt : o.prompt + noSearchNote,
    config: {
      systemInstruction: o.system,
      maxOutputTokens: 16000,
      ...(search ? { tools: [{ googleSearch: {} }] } : {}),
      ...(o.signal ? { abortSignal: o.signal } : {}),
    },
  });

  const models = await flashModels(ai);
  const preferred = prefs.geminiModel && models.includes(prefs.geminiModel) ? prefs.geminiModel : models[0];
  const order = [preferred, ...models.filter((m) => m !== preferred)];
  let lastErr: unknown = null;

  for (const model of order) {
    try {
      let res;
      try {
        res = await call(model, useSearch);
        if (useSearch) aiPrefs.setGeminiSearch('yes');
      } catch (e) {
        if (useSearch && isQuota(e, ApiError)) {
          // ¿Es la búsqueda lo que no está incluido? Repetir sin ella.
          res = await call(model, false);
          aiPrefs.setGeminiSearch('no');
          useSearch = false; searchDropped = true;
        } else throw e;
      }
      if (model !== prefs.geminiModel) aiPrefs.setGeminiModel(model);

      const cand = res.candidates?.[0];
      if (cand?.finishReason === 'SAFETY' || cand?.finishReason === 'PROHIBITED_CONTENT' || res.promptFeedback?.blockReason) {
        throw new AiError('Gemini no ha podido completar esta tarea por sus filtros de seguridad. Prueba a reformularla.', false);
      }
      let text = (res.text ?? '').trim();
      if (!text) throw new AiError('Gemini no devolvió contenido. Se reintentará.', true);
      if (searchDropped) text += '\n\n> ⚠️ Hecho **sin búsqueda en internet**: tu clave gratuita de Gemini no incluye la búsqueda de Google. Para datos actuales (empresas reales, tendencias, tiempo) usa Claude en Perfil o activa la facturación en Google AI Studio.';
      const sources = new Map<string, string>();
      for (const c of cand?.groundingMetadata?.groundingChunks ?? []) {
        if (c.web?.uri) sources.set(c.web.uri, c.web.title || c.web.domain || 'Fuente');
      }
      return { text, sources: [...sources].map(([url, title]) => ({ url, title })), costUsd: 0, model };
    } catch (e) {
      if (e instanceof AiError) throw e;
      lastErr = e;
      // Saturado / no disponible / sin cuota en ESTE modelo → probar el siguiente.
      if (e instanceof ApiError && (e.status === 503 || e.status === 404 || e.status === 429 || e.status === 500)) continue;
      break;
    }
  }

  const e = lastErr;
  if (e instanceof ApiError) {
    const msg = e.message.toLowerCase();
    if (e.status === 400 && msg.includes('api key')) throw new AiError('La clave de Gemini no es válida. Revísala en Perfil.', false);
    if (e.status === 401 || e.status === 403) throw new AiError('Tu clave de Gemini no tiene permiso. Crea una nueva en aistudio.google.com.', false);
    if (e.status === 429) throw new AiError('Has llegado al límite gratuito de Gemini por ahora. Se reintentará más tarde.', true);
    if (e.status === 503 || e.status >= 500) throw new AiError('Los modelos gratuitos de Gemini están saturados ahora mismo. Se reintentará en unos minutos.', true);
    throw new AiError(`Petición rechazada por Gemini: ${e.message.slice(0, 200)}`, false);
  }
  if (!navigator.onLine || /fetch|network/i.test((e as Error)?.message ?? '')) throw new AiError('Sin conexión con Gemini. Se reintentará cuando vuelva la red.', true);
  throw new AiError((e as Error)?.message || 'Error desconocido', true);
}

/** Comprueba la clave (elige automáticamente un modelo que funcione). */
export async function testGemini(): Promise<string> {
  modelList = null;
  const r = await runGemini({ system: 'Responde en una sola línea.', prompt: 'Di «Conexión correcta» y nada más.', webSearches: 0, effort: 'low' });
  return r.text;
}
