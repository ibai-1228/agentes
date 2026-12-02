// Núcleo de IA compartido por la app (navegador) y el servidor (GitHub Actions).
// No depende de localStorage ni de la interfaz: recibe claves y preferencias por parámetro.
import type Anthropic from '@anthropic-ai/sdk';
import type { GoogleGenAI } from '@google/genai';

export interface RunOptions {
  system: string;
  prompt: string;
  /** Búsquedas web máximas (0 = sin búsqueda web). */
  webSearches: number;
  effort: 'low' | 'medium' | 'high';
  signal?: AbortSignal;
}

export interface RunResult {
  text: string;
  sources: { title: string; url: string }[];
  costUsd: number;
  model: string;
}

export class AiError extends Error {
  constructor(message: string, readonly retryable: boolean) { super(message); }
}

const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/* ------------------------------------------------------------------ Claude */

export const CLAUDE_PRICES: Record<string, [number, number]> = {
  'claude-opus-5-5': [4, 20], 'claude-sonnet-5-5': [2, 10], 'claude-haiku-5-5': [0.1, 0.5],
};

function claudeCost(model: string, usage: Anthropic.Beta.BetaUsage): number {
  const [inP, outP] = CLAUDE_PRICES[model] ?? CLAUDE_PRICES['claude-opus-5-5'];
  const input = usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) * 1.25 + (usage.cache_read_input_tokens ?? 0) * 0.1;
  const searches = usage.server_tool_use?.web_search_requests ?? 0;
  return (input * inP + usage.output_tokens * outP) / 1e6 + searches * 0.01;
}

/**
 * Claude con streaming (respuestas largas sin timeouts), búsqueda web del
 * servidor de Anthropic y reanudación de `pause_turn`.
 */
export async function claudeGenerate(cfg: { apiKey: string; model: string }, o: RunOptions): Promise<RunResult> {
  const { default: AnthropicSDK } = await import('@anthropic-ai/sdk');
  const client = new AnthropicSDK({ apiKey: cfg.apiKey, dangerouslyAllowBrowser: true, maxRetries: 2, timeout: 10 * 60_000 });
  const model = cfg.model;
  const tools: Anthropic.Beta.BetaToolUnion[] = o.webSearches > 0
    ? [{ type: 'web_search_20260209', name: 'web_search', max_uses: o.webSearches, user_location: { type: 'approximate', country: 'ES', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } }]
    : [];
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: o.prompt }];
  const texts: string[] = [];
  const sources = new Map<string, string>();
  let cost = 0;
  let servedBy = model;
  try {
    for (let turn = 0; turn < 6; turn++) {
      const stream = client.beta.messages.stream({
        model, max_tokens: 32000, system: o.system, messages,
        thinking: { type: 'adaptive' },
        output_config: { effort: o.effort },
        ...(tools.length ? { tools } : {}),
        // Si el modelo rechaza la petición por un falso positivo, la API la reintenta con otro adecuado (no aplica a Haiku).
        ...(model === 'claude-haiku-5-5' ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
      }, { signal: o.signal });
      const msg = await stream.finalMessage();
      cost += claudeCost(model, msg.usage);
      servedBy = msg.model;
      for (const b of msg.content) {
        if (b.type === 'text') {
          texts.push(b.text);
          for (const c of b.citations ?? []) if (c.type === 'web_search_result_location') sources.set(c.url, c.title ?? c.url);
        }
      }
      if (msg.stop_reason === 'refusal') throw new AiError('Claude no ha podido completar esta tarea por sus políticas de seguridad. Prueba a reformularla.', false);
      if (msg.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content: msg.content }); continue; }
      break;
    }
  } catch (e) {
    if (e instanceof AiError) throw Object.assign(e, { costUsd: cost });
    const A = AnthropicSDK;
    let err: AiError;
    if (e instanceof A.AuthenticationError) err = new AiError('La clave de Anthropic no es válida. Revísala en Perfil.', false);
    else if (e instanceof A.PermissionDeniedError) err = new AiError('Tu clave de Anthropic no tiene permiso para este modelo.', false);
    else if (e instanceof A.RateLimitError) err = new AiError('Demasiadas peticiones seguidas. Se reintentará en unos minutos.', true);
    else if (e instanceof A.BadRequestError) err = e.message.toLowerCase().includes('credit')
      ? new AiError('Tu cuenta de Anthropic no tiene saldo. Añade crédito en console.anthropic.com.', false)
      : new AiError(`Petición rechazada: ${e.message}`, false);
    else if (e instanceof A.APIConnectionError) err = new AiError('Sin conexión con Claude. Se reintentará cuando vuelva la red.', true);
    else if (e instanceof A.APIError) err = new AiError(`Error del servicio de IA (${e.status ?? '?'}). Se reintentará.`, true);
    else err = new AiError((e as Error).message || 'Error desconocido', true);
    throw Object.assign(err, { costUsd: cost });
  }
  const text = texts.join('').trim();
  if (!text) throw Object.assign(new AiError('Claude no devolvió contenido. Se reintentará.', true), { costUsd: cost });
  return { text, sources: [...sources].map(([url, title]) => ({ url, title })), costUsd: cost, model: servedBy };
}

/* ------------------------------------------------------------------ Gemini */

export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
/** Modelos de reserva conocidos (el plan gratuito a veces satura los más nuevos). */
const GEMINI_FALLBACKS = ['gemini-2.5-flash', 'gemini-flash-latest'];
const modelCache = new Map<string, string[]>();

/** Modelos «flash» estables de la clave, del más nuevo al más antiguo. */
async function flashModels(ai: GoogleGenAI, apiKey: string): Promise<string[]> {
  const hit = modelCache.get(apiKey);
  if (hit) return hit;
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
  const list = [...new Set([...(ids.length ? ids : [DEFAULT_GEMINI_MODEL]), ...GEMINI_FALLBACKS])];
  modelCache.set(apiKey, list);
  return list;
}
export const resetGeminiModels = () => modelCache.clear();

export interface GeminiOutcome extends RunResult {
  /** true/false si se ha podido comprobar si la clave incluye búsqueda de Google. */
  searchAvailable: boolean | null;
}

/**
 * Gemini (Google AI Studio):
 *  - Si un modelo está saturado (503), no existe (404) o sin cuota (429), prueba el siguiente.
 *  - Si la búsqueda de Google no está incluida en la clave (429 con búsqueda), repite sin ella y avisa.
 */
export async function geminiGenerate(
  cfg: { apiKey: string; preferredModel?: string; searchKnownOff?: boolean },
  o: RunOptions,
): Promise<GeminiOutcome> {
  const { GoogleGenAI, ApiError } = await import('@google/genai');
  // Un solo intento por modelo y tiempo máximo: si uno está saturado, pasar enseguida al siguiente.
  const ai = new GoogleGenAI({ apiKey: cfg.apiKey, apiVersion: 'v1beta', httpOptions: { retryOptions: { attempts: 1 }, timeout: 120_000 } });
  let useSearch = o.webSearches > 0 && !cfg.searchKnownOff;
  let searchDropped = o.webSearches > 0 && !useSearch;
  let searchAvailable: boolean | null = null;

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

  const models = await flashModels(ai, cfg.apiKey);
  const preferred = cfg.preferredModel && models.includes(cfg.preferredModel) ? cfg.preferredModel : models[0];
  const order = [preferred, ...models.filter((m) => m !== preferred)];
  let lastErr: unknown = null;

  for (const model of order) {
    try {
      let res;
      try {
        res = await call(model, useSearch);
        if (useSearch) searchAvailable = true;
      } catch (e) {
        if (useSearch && e instanceof ApiError && e.status === 429) {
          res = await call(model, false); // ¿la búsqueda no está incluida? repetir sin ella
          searchAvailable = false; useSearch = false; searchDropped = true;
        } else throw e;
      }
      const cand = res.candidates?.[0];
      if (cand?.finishReason === 'SAFETY' || cand?.finishReason === 'PROHIBITED_CONTENT' || res.promptFeedback?.blockReason) {
        throw new AiError('Gemini no ha podido completar esta tarea por sus filtros de seguridad. Prueba a reformularla.', false);
      }
      let text = (res.text ?? '').trim();
      if (!text) throw new AiError('Gemini no devolvió contenido. Se reintentará.', true);
      if (searchDropped) text += '\n\n> ⚠️ Hecho **sin búsqueda en internet**: tu clave gratuita de Gemini no incluye la búsqueda de Google. Para datos actuales (empresas reales, tendencias, tiempo) usa Claude o activa la facturación en Google AI Studio.';
      const sources = new Map<string, string>();
      for (const c of cand?.groundingMetadata?.groundingChunks ?? []) if (c.web?.uri) sources.set(c.web.uri, c.web.title || c.web.domain || 'Fuente');
      return { text, sources: [...sources].map(([url, title]) => ({ url, title })), costUsd: 0, model, searchAvailable };
    } catch (e) {
      if (e instanceof AiError) throw e;
      lastErr = e;
      if (e instanceof ApiError && [404, 429, 500, 503].includes(e.status)) continue; // probar el siguiente modelo
      if (/abort|timeout|timed out/i.test(`${(e as Error)?.name} ${(e as Error)?.message}`)) continue; // tardó demasiado
      break;
    }
  }
  const e = lastErr;
  if (e instanceof ApiError) {
    const msg = e.message.toLowerCase();
    if (e.status === 400 && msg.includes('api key')) throw new AiError('La clave de Gemini no es válida. Revísala.', false);
    if (e.status === 401 || e.status === 403) throw new AiError('La clave de Gemini no tiene permiso. Crea una nueva en aistudio.google.com.', false);
    if (e.status === 429) throw new AiError('Has llegado al límite gratuito de Gemini por ahora. Se reintentará más tarde.', true);
    if (e.status >= 500) throw new AiError('Los modelos gratuitos de Gemini están saturados ahora mismo. Se reintentará en unos minutos.', true);
    throw new AiError(`Petición rechazada por Gemini: ${e.message.slice(0, 200)}`, false);
  }
  if (offline() || /fetch|network/i.test((e as Error)?.message ?? '')) throw new AiError('Sin conexión con Gemini. Se reintentará cuando vuelva la red.', true);
  throw new AiError((e as Error)?.message || 'Error desconocido', true);
}
