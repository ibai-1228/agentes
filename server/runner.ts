/**
 * PIXEL WORKERS · servidor 24/7 (se ejecuta en GitHub Actions cada ~15 min).
 *
 * 1. Lanza las automatizaciones que tocan (a la hora del usuario).
 * 2. Ejecuta con IA las tareas pendientes (Gemini gratis o Claude).
 * 3. Envía las notificaciones push al móvil de las automatizaciones terminadas
 *    (también de las que terminó un dispositivo con la app abierta).
 *
 * Usa las MISMAS transiciones atómicas e ids deterministas que la app, así que
 * puede convivir con la app abierta en cualquier dispositivo sin duplicar nada.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import * as webpush from 'web-push';
import { agentByKind, generalPrompt, nextRun, systemPrompt, type AgentContext } from '../src/ai/agents';
import { AiError, claudeGenerate, geminiGenerate, type RunOptions, type RunResult } from '../src/ai/core';
import { formatResult } from '../src/ai/format';
import { hash } from '../src/data/results';
import type { Activity, Automation, AgentKind, Settings, Task, Worker } from '../src/data/types';
import { calendarForPrompt } from '../src/integrations/calendar-text';
import { PUBLIC_SUPABASE_URL } from '../src/config';
import { createECDH } from 'node:crypto';
import { mkdtempSync, readFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeVideo, type VideoSpec } from './video/make';
import { parseSpec, scriptPrompt } from './video/script';

const env = (k: string) => (process.env[k] ?? '').trim();
const SUPABASE_URL = env('SUPABASE_URL') || PUBLIC_SUPABASE_URL;
const SERVICE_KEY = env('SUPABASE_SERVICE_KEY');
const GEMINI_KEY = env('GEMINI_API_KEY');
const ANTHROPIC_KEY = env('ANTHROPIC_API_KEY');
const PROVIDER = env('AI_PROVIDER') || (GEMINI_KEY ? 'gemini' : ANTHROPIC_KEY ? 'anthropic' : '');
const ANTHROPIC_MODEL = env('ANTHROPIC_MODEL') || 'claude-opus-5-5';
const VAPID_PRIVATE = env('VAPID_PRIVATE_KEY');
const [owner, repo] = env('GITHUB_REPOSITORY').split('/');
const APP_URL = env('APP_URL') || (owner && repo ? `https://${owner}.github.io/${repo}/` : 'https://localhost/');
const MAX_TASKS_PER_RUN = Number(env('MAX_TASKS_PER_RUN') || 6);
const DEADLINE = Date.now() + 9 * 60_000; // no empezar tareas nuevas pasado este tiempo
const STALE_MS = 15 * 60_000;

const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const iso = () => new Date().toISOString();
const uid = () => crypto.randomUUID();

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.log('Falta configurar SUPABASE_URL y SUPABASE_SERVICE_KEY en GitHub → Settings → Secrets and variables → Actions. Nada que hacer.');
  process.exit(0);
}
const sb: SupabaseClient = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

async function must<T>(p: PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(`${what}: ${error.message}`);
  return data as T;
}

/* ------------------------------------------------------------- utilidades */

let settingsByUser = new Map<string, Settings>();
function useTz(userId: string) {
  // Las horas (08:00…) y las fechas de los prompts son las del usuario, no las del servidor (UTC).
  process.env.TZ = settingsByUser.get(userId)?.timezone || 'Europe/Madrid';
}

async function activity(row: Omit<Activity, 'updated_at'>) {
  await sb.from('activity').upsert({ ...row, updated_at: row.created_at }, { ignoreDuplicates: true });
}

async function transition(id: string, from: Task['status'], patch: Partial<Task>): Promise<Task | null> {
  const { data, error } = await sb.from('tasks').update(patch).eq('id', id).eq('status', from).select();
  if (error) { log('transición fallida', id, error.message); return null; }
  return (data?.[0] as Task) ?? null;
}

/* -------------------------------------------- 1) automatizaciones vencidas */

async function queueDueAutomations() {
  const due = await must<Automation[]>(sb.from('automations').select('*').eq('enabled', true).lte('next_run_at', iso()), 'automatizaciones');
  for (const a of due) {
    if (!a.kind || a.kind === 'simple') continue; // las antiguas (simuladas) las lleva la app
    useTz(a.user_id);
    // Misma representación que la app («…Z» con milisegundos) para que el id de la tarea coincida siempre.
    const slot = new Date(a.next_run_at).toISOString();
    // Reprogramar con compare-and-set: si la app ya lo hizo, no hacemos nada.
    const next = nextRun(a.schedule ?? null, new Date(Math.max(Date.now(), Date.parse(slot))), a.interval_minutes);
    const { data: moved } = await sb.from('automations')
      .update({ last_run_at: slot, next_run_at: next, updated_at: iso() }).eq('id', a.id).lte('next_run_at', slot).select('id');
    const taskId = `${a.id}@${slot}`;
    const kind = a.kind as AgentKind;
    const agent = agentByKind(kind);
    const task: Task = {
      id: taskId, user_id: a.user_id, title: a.task_title, description: `Automatización «${a.name}»`,
      worker_id: a.worker_id, status: 'pending', priority: 'normal',
      duration_ms: kind === 'lead_finder' ? 150_000 : agent ? 60_000 : 30_000,
      result: null, automation_id: a.id, payload: { kind, config: a.config ?? {} }, notified: false,
      created_at: slot, started_at: null, completed_at: null, updated_at: slot,
    };
    await sb.from('tasks').upsert(task, { ignoreDuplicates: true });
    if (moved?.length) {
      await activity({ id: `${taskId}:run`, user_id: a.user_id, kind: 'automation_run', message: `«${a.name}» en marcha (servidor)`, worker_id: a.worker_id, task_id: taskId, created_at: iso() });
      log('automatización en marcha:', a.name, '→ próxima', next);
    }
  }
}

/* ------------------------------------------------------ 2) ejecutar tareas */

async function runAi(o: RunOptions): Promise<RunResult> {
  if (PROVIDER === 'anthropic') return claudeGenerate({ apiKey: ANTHROPIC_KEY, model: ANTHROPIC_MODEL }, o);
  return geminiGenerate({ apiKey: GEMINI_KEY }, o);
}

/** IA para la cadena de vídeos: Claude si hay clave de Anthropic (más creativo), si no Gemini. */
async function chainAi(o: RunOptions): Promise<RunResult> {
  if (ANTHROPIC_KEY) return claudeGenerate({ apiKey: ANTHROPIC_KEY, model: ANTHROPIC_MODEL }, o);
  return geminiGenerate({ apiKey: GEMINI_KEY }, o);
}

const RENDER_MODE = process.argv.includes('--render');
let needsRender = false;

/** Trabajador adecuado para cada paso de la cadena (por su rol), o el primero libre. */
function pickWorker(workers: Worker[], kind: string, fallback: string | null): string | null {
  const byRole = (re: RegExp) => workers.find((w) => re.test(w.role.toLowerCase()))?.id ?? null;
  if (kind === 'tiktok_factory') return byRole(/contenido|creador|redact/) ?? fallback;
  if (kind === 'chain_script') return byRole(/v[ií]deo|productor|guion/) ?? fallback;
  return fallback;
}

async function processTasks() {
  if (!PROVIDER && !ANTHROPIC_KEY) { log('Sin GEMINI_API_KEY ni ANTHROPIC_API_KEY: el servidor no ejecuta tareas (solo avisos).'); return; }

  // Tareas de IA abandonadas (un dispositivo se cerró a mitad) → otra vez a la cola.
  const running = await must<Task[]>(sb.from('tasks').select('*').eq('status', 'running'), 'tareas en curso');
  for (const t of running) {
    const limit = t.payload?.kind === 'chain_render' ? 40 * 60_000 : STALE_MS;
    if (t.payload?.mode === 'ai' && t.started_at && Date.now() - Date.parse(t.started_at) > limit) {
      await transition(t.id, 'running', { status: 'pending', started_at: null, updated_at: iso() });
    }
  }

  const since = new Date(Date.now() - 3 * 86_400_000).toISOString();
  const all = (await must<Task[]>(sb.from('tasks').select('*').eq('status', 'pending').gte('created_at', since).order('created_at'), 'pendientes'))
    .filter((t) => !(t.automation_id && !t.payload)) // las simuladas antiguas, para la app
    .filter((t) => !t.payload?.config?.__retryAt || Date.parse(t.payload.config.__retryAt) <= Date.now())
    .sort((a, b) => ({ high: 0, normal: 1, low: 2 }[a.priority] - { high: 0, normal: 1, low: 2 }[b.priority]) || a.created_at.localeCompare(b.created_at));
  // El montaje de vídeo necesita Chromium y ffmpeg: va en un paso aparte del workflow (--render).
  needsRender = all.some((t) => t.payload?.kind === 'chain_render');
  const pending = all.filter((t) => (t.payload?.kind === 'chain_render') === RENDER_MODE);

  let done = 0;
  for (const task of pending) {
    if (done >= (RENDER_MODE ? 2 : MAX_TASKS_PER_RUN) || Date.now() > DEADLINE + (RENDER_MODE ? 10 * 60_000 : 0)) break;
    useTz(task.user_id);
    const kind = task.payload?.kind ?? 'general';
    const workers = await must<Worker[]>(sb.from('workers').select('*').eq('user_id', task.user_id), 'trabajadores');
    let wid = task.worker_id && workers.some((w) => w.id === task.worker_id) ? task.worker_id : null;
    wid ??= workers[0]?.id ?? null;
    if (kind === 'tiktok_factory') wid = pickWorker(workers, kind, wid); // las ideas, el de contenido
    const startedAt = iso();
    const payload = { kind, config: task.payload?.config ?? {}, mode: 'ai' as const };
    const claimed = await transition(task.id, 'pending', { status: 'running', worker_id: wid, started_at: startedAt, updated_at: startedAt, payload });
    if (!claimed) continue; // otro dispositivo se adelantó
    done++;
    const worker = workers.find((w) => w.id === wid);
    await activity({ id: `${task.id}:start:${startedAt}`, user_id: task.user_id, kind: 'task_started', message: `${worker?.name ?? 'Un trabajador'} empieza «${task.title}»`, worker_id: wid, task_id: task.id, created_at: startedAt });
    log('ejecutando:', task.title);

    try {
      const ctx = await contextFor(claimed, worker);
      if (kind === 'tiktok_factory' || kind === 'chain_script' || kind === 'chain_render') {
        await runChainStep(claimed, kind, payload.config, ctx, workers, worker);
        continue;
      }
      const agent = agentByKind(kind);
      const res = await runAi({
        system: systemPrompt(ctx),
        prompt: agent ? agent.prompt(payload.config, ctx) : generalPrompt(claimed, ctx),
        webSearches: agent ? agent.webSearches(payload.config) : 3,
        effort: agent?.effort ?? 'medium',
      });
      const t = iso();
      const row = await transition(task.id, 'running', { status: 'done', completed_at: t, updated_at: t, result: formatResult(res), notified: false });
      if (row) await finish(row, worker, true);
      log('  ✔ hecho con', res.model);
    } catch (e) {
      const err = e instanceof AiError ? e : new AiError((e as Error).message, true);
      const attempts = (Number(payload.config.__attempts) || 0) + 1;
      if (err.retryable && attempts < 3) {
        await transition(task.id, 'running', {
          status: 'pending', started_at: null, updated_at: iso(),
          payload: { kind: payload.kind, config: { ...payload.config, __attempts: String(attempts), __retryAt: new Date(Date.now() + attempts * 20 * 60_000).toISOString() } },
        });
        log('  ↻ reintento más tarde:', err.message);
      } else {
        const t = iso();
        const row = await transition(task.id, 'running', { status: 'failed', completed_at: t, updated_at: t, result: err.message, notified: false });
        if (row) await finish(row, worker, false, err.message);
        log('  ✘ fallo:', err.message);
      }
    }
  }
}

/* ------------------------------------------------- cadena de vídeos TikTok */

async function nextStep(prev: Task, kind: 'chain_script' | 'chain_render', title: string, config: Record<string, string>, workerId: string | null) {
  const t = iso();
  const task: Task = {
    id: `${prev.id}>${kind}`, user_id: prev.user_id, title: title.slice(0, 120), description: `Paso de la cadena «${prev.title}»`,
    worker_id: workerId, status: 'pending', priority: 'normal', duration_ms: kind === 'chain_render' ? 240_000 : 60_000,
    result: null, automation_id: prev.automation_id, payload: { kind, config }, notified: false,
    created_at: t, started_at: null, completed_at: null, updated_at: t,
  };
  await sb.from('tasks').upsert(task, { ignoreDuplicates: true });
}

async function runChainStep(task: Task, kind: string, cfg: Record<string, string>, ctx: AgentContext, workers: Worker[], worker: Worker | undefined) {
  const finishStep = async (result: string, extra: Partial<Task> = {}) => {
    const t = iso();
    // Los pasos intermedios no avisan al móvil: solo el vídeo final.
    const row = await transition(task.id, 'running', { status: 'done', completed_at: t, updated_at: t, result, notified: kind !== 'chain_render', ...extra });
    if (row) await finish(row, worker, true);
    return row;
  };

  if (kind === 'tiktok_factory') {
    // 1) IDEAS: el trabajador de contenido elige el tema del vídeo.
    const res = await chainAi({
      system: systemPrompt(ctx),
      prompt: `Propón UNA idea para un vídeo de TikTok de ${cfg.duration || '60 segundos'} sobre: ${cfg.topic || 'curiosidades'}.
Público: ${cfg.audience || 'general, en España'}.
Busca una pregunta cotidiana que la gente se haga y que tenga una explicación sorprendente pero verdadera (estilo «¿por qué…?», «¿cómo es posible que…?»).
Responde con:
## Idea
Una línea con la pregunta gancho.
## Puntos clave
5-8 viñetas con la explicación paso a paso y datos prudentes (si una cifra no es segura, dilo como aproximación).
## Conclusión
Una frase final con consejo o reflexión.${ctx.previous.length ? `\n\nNo repitas estas ideas anteriores:\n${ctx.previous.map((p) => `- ${p.split('\n').find((l) => l.trim() && !l.startsWith('#'))?.slice(0, 140)}`).join('\n')}` : ''}`,
      webSearches: 0, effort: 'medium',
    });
    const row = await finishStep(formatResult(res));
    const pubWorker = (await must<Automation[]>(sb.from('automations').select('*').eq('id', task.automation_id ?? ''), 'automatización'))[0]?.worker_id ?? null;
    const idea = res.text.split('\n').find((l) => l.trim() && !l.startsWith('#'))?.trim() ?? task.title;
    if (row) await nextStep(row, 'chain_script', `Guion: ${idea}`, { ...cfg, idea: res.text.slice(0, 4000), publisher: pubWorker ?? '' }, pickWorker(workers, 'chain_script', worker?.id ?? null));
    log('  ✔ idea lista → guion');
    return;
  }

  if (kind === 'chain_script') {
    // 2) GUION: Claude compone las escenas con la biblioteca de ilustraciones.
    const res = await chainAi({
      system: 'Eres guionista de vídeos explicativos animados para TikTok. Respondes solo con JSON válido.',
      prompt: scriptPrompt(cfg.idea || task.title, { audience: cfg.audience, duration: cfg.duration }),
      webSearches: 0, effort: 'medium',
    });
    const spec = parseSpec(res.text);
    spec.voice = cfg.voice || 'Puck';
    const summary = `## ${spec.title}\n\n${spec.scenes.map((s, i) => `${i + 1}. ${s.narration}`).join('\n')}\n\n_${spec.scenes.length} escenas · guion de ${res.model}_`;
    const row = await finishStep(summary);
    if (row) await nextStep(row, 'chain_render', `Vídeo: ${spec.title}`, { spec: JSON.stringify(spec), caption: [spec.caption, ...(spec.hashtags ?? [])].filter(Boolean).join(' ') }, cfg.publisher || pickWorker(workers, 'chain_render', worker?.id ?? null));
    log('  ✔ guion listo → montaje');
    return;
  }

  // 3) MONTAJE: voz, subtítulos, animación y MP4; se guarda en Supabase Storage.
  if (!GEMINI_KEY) throw new AiError('Falta GEMINI_API_KEY en GitHub para generar la voz del vídeo.', false);
  const spec = JSON.parse(cfg.spec || '{}') as VideoSpec;
  const dir = mkdtempSync(join(tmpdir(), 'pw-'));
  const file = join(dir, 'video.mp4');
  const { duration } = await makeVideo(spec, file, GEMINI_KEY);
  await sb.storage.createBucket('videos', { public: false }).catch(() => undefined); // ya existe → no pasa nada
  const path = `${task.user_id}/${task.id.replace(/[^a-zA-Z0-9_-]/g, '_')}.mp4`;
  const up = await sb.storage.from('videos').upload(path, readFileSync(file), { contentType: 'video/mp4', upsert: true });
  if (up.error) throw new AiError(`No se pudo guardar el vídeo: ${up.error.message}`, true);
  const signed = await sb.storage.from('videos').createSignedUrl(path, 60 * 60 * 24 * 30);
  if (signed.error || !signed.data) throw new AiError(`No se pudo crear el enlace del vídeo: ${signed.error?.message}`, true);
  const url = signed.data.signedUrl;
  const result = `## 🎬 ${spec.title}\n\nTu vídeo de ${Math.round(duration)} s está listo para subir a TikTok.\n\n**Texto para publicar:**\n${cfg.caption || spec.title}\n\n[Descargar el vídeo](${url})\n\n_El enlace caduca en 30 días._`;
  await finishStep(result, { payload: { kind: 'chain_render', config: { caption: cfg.caption || spec.title, videoUrl: url, title: spec.title } } });
  log('  ✔ vídeo subido:', path);
}

async function contextFor(task: Task, worker: Worker | undefined): Promise<AgentContext> {
  const s = settingsByUser.get(task.user_id);
  const others = await must<Task[]>(sb.from('tasks').select('title,priority,status,automation_id,id').eq('user_id', task.user_id).in('status', ['pending', 'running']).limit(40), 'contexto');
  const previous = task.automation_id
    ? await must<Task[]>(sb.from('tasks').select('result,payload,id').eq('automation_id', task.automation_id).eq('status', 'done').neq('id', task.id).order('completed_at', { ascending: false }).limit(3), 'anteriores')
    : [];
  const ctx: AgentContext = {
    now: new Date(),
    userName: s?.display_name || 'Jefe/a',
    workerName: worker?.name ?? 'Trabajador',
    workerRole: worker?.role ?? 'Asistente',
    pendingTasks: others.filter((x) => !x.automation_id && x.id !== task.id).slice(0, 25).map((x) => ({ title: x.title, priority: x.priority, status: x.status })),
    previous: previous.filter((x) => x.result && x.payload?.mode === 'ai').map((x) => x.result!),
  };
  if (task.payload?.kind === 'daily_assistant' && task.payload.config?.calendar !== 'No') ctx.calendar = calendarForPrompt(s?.calendar_cache);
  return ctx;
}

async function finish(task: Task, worker: Worker | undefined, ok: boolean, why = '') {
  if (ok && worker) {
    const fresh = await must<Worker[]>(sb.from('workers').select('*').eq('id', worker.id), 'trabajador');
    const w = fresh[0];
    if (w) await sb.from('workers').update({ tasks_done: w.tasks_done + 1, level: 1 + Math.floor((w.tasks_done + 1) / 5), updated_at: iso() }).eq('id', w.id);
  }
  await activity({
    id: `${task.id}:end:${task.started_at}`, user_id: task.user_id, kind: ok ? 'task_done' : 'task_failed',
    message: `${worker?.name ?? 'Alguien'} ${ok ? 'completó' : 'no pudo completar'} «${task.title}»${why ? `: ${why}` : ''}`,
    worker_id: task.worker_id, task_id: task.id, created_at: iso(),
  });
}

/* --------------------------------------------------- 3) notificaciones push */

interface PushRow { id: string; user_id: string; subscription: webpush.PushSubscription }

async function sendNotifications() {
  if (!VAPID_PRIVATE) { log('Sin VAPID_PRIVATE_KEY: no se envían notificaciones push.'); return; }
  // La clave pública se deriva de la privada: solo hace falta guardar un secreto.
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(Buffer.from(VAPID_PRIVATE, 'base64url'));
  webpush.setVapidDetails(APP_URL, ecdh.getPublicKey().toString('base64url'), VAPID_PRIVATE);
  const since = new Date(Date.now() - 36 * 3_600_000).toISOString();
  const toNotify = await must<Task[]>(sb.from('tasks').select('*').eq('notified', false).in('status', ['done', 'failed'])
    .not('automation_id', 'is', null).gte('completed_at', since), 'avisos');
  if (!toNotify.length) return;
  const subs = await must<PushRow[]>(sb.from('push_subscriptions').select('*'), 'suscripciones');

  for (const t of toNotify) {
    // Marcar primero (compare-and-set) para no avisar dos veces si se solapan dos ejecuciones.
    const { data: mine } = await sb.from('tasks').update({ notified: true }).eq('id', t.id).eq('notified', false).select('id');
    if (!mine?.length) continue;
    const ok = t.status === 'done';
    const body = !ok ? (t.result ?? 'No se pudo completar. Ábrelo para ver el motivo.')
      : t.payload?.kind === 'chain_render' ? `${t.payload.config?.title ?? t.title} · Toca para verlo y subirlo a TikTok` : resumen(t.result ?? '');
    const payload = JSON.stringify({
      title: !ok ? `⚠️ ${t.title}` : t.payload?.kind === 'chain_render' ? '🎬 ¡Tu vídeo está listo!' : `✅ ${t.title}`,
      body: body.slice(0, 180),
      url: `${APP_URL}?task=${encodeURIComponent(t.id)}`,
      tag: t.id,
    });
    let delivered = 0, transient = 0;
    for (const s of subs.filter((x) => x.user_id === t.user_id)) {
      try {
        await webpush.sendNotification(s.subscription, payload, { TTL: 24 * 3600, urgency: 'high' });
        delivered++;
        log('aviso enviado:', t.title);
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) { await sb.from('push_subscriptions').delete().eq('id', s.id); log('suscripción caducada eliminada'); }
        else { transient++; log('error enviando aviso:', code, (e as Error).message); }
      }
    }
    // Si no llegó a ningún dispositivo por un fallo temporal, reintentarlo en la próxima ejecución.
    if (!delivered && transient) await sb.from('tasks').update({ notified: false }).eq('id', t.id);
  }
}

/** Primera línea útil del resultado, sin Markdown, para el texto del aviso. */
function resumen(md: string) {
  const line = md.split('\n').map((l) => l.replace(/[#*_`>|]/g, '').trim()).find((l) => l.length > 15 && !/^-+$/.test(l));
  return line ?? 'Tu trabajador ha terminado. Toca para verlo.';
}

/* ---------------------------------------------------------------- principal */

async function main() {
  const settings = await must<Settings[]>(sb.from('settings').select('*'), 'ajustes');
  settingsByUser = new Map(settings.map((s) => [s.user_id, s]));
  if (!RENDER_MODE) await queueDueAutomations();
  await processTasks();
  await sendNotifications();
  // Indicar al workflow si hace falta el paso de montaje de vídeo (Chromium + ffmpeg).
  if (!RENDER_MODE && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `needs_render=${needsRender}\n`);
  log(RENDER_MODE ? 'montaje terminado.' : `listo. Proveedor: ${ANTHROPIC_KEY ? 'Claude (vídeos) / ' : ''}${PROVIDER || '—'}${needsRender ? ' · hay vídeos por montar' : ''}`, '|', hash(String(Date.now())) % 1000);
}

main().catch((e) => { console.error(e); process.exit(1); });

// Evitar avisos de variables no usadas en entornos sin tareas.
void uid; // reservado
