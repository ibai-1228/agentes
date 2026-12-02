import type Anthropic from '@anthropic-ai/sdk';
import { MODELS, aiPrefs, type ModelId } from './settings';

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

let sdk: Promise<typeof import('@anthropic-ai/sdk')> | null = null;
/** El SDK solo se descarga cuando hay que ejecutar un agente. */
const loadSdk = () => (sdk ??= import('@anthropic-ai/sdk'));

function estimateCost(model: ModelId, usage: Anthropic.Beta.BetaUsage): number {
  const p = MODELS.find((m) => m.id === model) ?? MODELS[0];
  const input = usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) * 1.25 + (usage.cache_read_input_tokens ?? 0) * 0.1;
  const searches = usage.server_tool_use?.web_search_requests ?? 0;
  return (input * p.inPerM + usage.output_tokens * p.outPerM) / 1e6 + searches * 0.01;
}

/**
 * Ejecuta un agente con Claude directamente desde el navegador, con la clave
 * del propio usuario. Usa streaming (respuestas largas sin timeouts), búsqueda
 * web del servidor cuando el agente la necesita y reanuda los `pause_turn`.
 */
export async function runClaude(o: RunOptions): Promise<RunResult> {
  const { apiKey, model } = aiPrefs.get();
  if (apiKey.trim().length <= 20) throw new AiError('Falta la clave de Anthropic. Añádela en Perfil → Inteligencia artificial.', false);
  const { default: AnthropicSDK } = await loadSdk();
  const client = new AnthropicSDK({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2, timeout: 10 * 60_000 });

  const tools: Anthropic.Beta.BetaToolUnion[] = o.webSearches > 0
    ? [{ type: 'web_search_20260209', name: 'web_search', max_uses: o.webSearches, user_location: { type: 'approximate', country: 'ES', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } }]
    : [];
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: o.prompt }];
  const texts: string[] = [];
  const sources = new Map<string, string>();
  let cost = 0;
  let servedBy: string = model;

  try {
    for (let turn = 0; turn < 6; turn++) {
      const stream = client.beta.messages.stream({
        model,
        max_tokens: 32000,
        system: o.system,
        messages,
        thinking: { type: 'adaptive' },
        output_config: { effort: o.effort },
        ...(tools.length ? { tools } : {}),
        // Si el modelo rechaza la petición por un falso positivo de seguridad,
        // la API la reintenta con otro modelo adecuado (no aplica a Haiku).
        ...(model === 'claude-haiku-5-5' ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
      }, { signal: o.signal });
      const msg = await stream.finalMessage();
      cost += estimateCost(model, msg.usage);
      servedBy = msg.model;

      for (const b of msg.content) {
        if (b.type === 'text') {
          texts.push(b.text);
          for (const c of b.citations ?? []) if (c.type === 'web_search_result_location') sources.set(c.url, c.title ?? c.url);
        }
      }
      if (msg.stop_reason === 'refusal') {
        throw new AiError('Claude no ha podido completar esta tarea por sus políticas de seguridad. Prueba a reformularla.', false);
      }
      if (msg.stop_reason === 'pause_turn') {
        // La búsqueda web llegó a su límite de pasos: reenviar para que continúe.
        messages.push({ role: 'assistant', content: msg.content });
        continue;
      }
      break;
    }
  } catch (e) {
    if (e instanceof AiError) throw e;
    const A = AnthropicSDK;
    if (e instanceof A.AuthenticationError) throw new AiError('La clave de API no es válida. Revísala en Perfil.', false);
    if (e instanceof A.PermissionDeniedError) throw new AiError('Tu clave de API no tiene permiso para este modelo.', false);
    if (e instanceof A.RateLimitError) throw new AiError('Demasiadas peticiones seguidas. Se reintentará en unos minutos.', true);
    if (e instanceof A.BadRequestError) {
      const m = e.message.toLowerCase();
      if (m.includes('credit')) throw new AiError('Tu cuenta de Anthropic no tiene saldo. Añade crédito en console.anthropic.com.', false);
      throw new AiError(`Petición rechazada: ${e.message}`, false);
    }
    if (e instanceof A.APIConnectionError) throw new AiError('Sin conexión con Claude. Se reintentará cuando vuelva la red.', true);
    if (e instanceof A.APIError) throw new AiError(`Error del servicio de IA (${e.status ?? '?'}). Se reintentará.`, true);
    throw new AiError((e as Error).message || 'Error desconocido', true);
  } finally {
    if (cost) aiPrefs.addSpend(cost);
  }

  const text = texts.join('').trim();
  if (!text) throw new AiError('Claude no devolvió contenido. Se reintentará.', true);
  return { text, sources: [...sources].map(([url, title]) => ({ url, title })), costUsd: cost, model: servedBy };
}

/** Comprobación rápida de la clave (coste ≈ 0). */
export async function testConnection(): Promise<string> {
  const r = await runClaude({ system: 'Responde en una sola línea.', prompt: 'Di «Conexión correcta» y nada más.', webSearches: 0, effort: 'low' });
  return r.text;
}
