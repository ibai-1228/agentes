import { create } from 'zustand';
import { idbGet, idbSet } from './idb';
import type { Backend, SyncState } from './backends/backend';
import { AGENTS, agentByKind, generalPrompt, nextRun, systemPrompt, type AgentContext } from '../ai/agents';
import { AiError } from '../ai/claude';
import { runAgent } from '../ai/run';
import { formatResult } from '../ai/format';
import { aiPrefs } from '../ai/settings';
import { plainText, section } from '../components/Markdown';
import { THEME_NAMES } from '../engine/sprites';
import { eventsToText, gcal } from '../integrations/gcal';
import { generateResult, hash } from './results';
import { seedSnapshot } from './seed';
import {
  SERVER_ONLY_KINDS, TABLES, type Activity, type ActivityKind, type AnyRow, type Automation, type Change, type ID,
  type AgentKind, type Priority, type Room, type RowByTable, type Schedule, type Settings, type Snapshot, type TableName, type Task, type Worker,
} from './types';

type Coll<T> = Record<ID, T>;

export interface AppState {
  ready: boolean;
  backendKind: 'local' | 'cloud' | null;
  userId: string | null;
  email: string | null;
  sync: SyncState;
  pending: number;
  lastSyncAt: number | null;
  rooms: Coll<Room>;
  workers: Coll<Worker>;
  tasks: Coll<Task>;
  automations: Coll<Automation>;
  activity: Coll<Activity>;
  settings: Coll<Settings>;
}

const initial: AppState = {
  ready: false, backendKind: null, userId: null, email: null, sync: 'connecting', pending: 0, lastSyncAt: null,
  rooms: {}, workers: {}, tasks: {}, automations: {}, activity: {}, settings: {},
};

export const useStore = create<AppState>(() => initial);
const get = useStore.getState;
const set = useStore.setState;

let backend: Backend | null = null;
let unsub: (() => void) | null = null;
let runnerTimer: ReturnType<typeof setInterval> | null = null;
let cacheTimer: ReturnType<typeof setTimeout> | null = null;
let calUnsub: (() => void) | null = null;

const now = () => new Date().toISOString();
export const uid = () => crypto.randomUUID();

/* ------------------------------------------------------------------ merge */

function toColl<T extends { id: ID }>(rows: T[]): Coll<T> {
  const o: Coll<T> = {};
  for (const r of rows) o[r.id] = r;
  return o;
}

function applyChanges(changes: Change[]) {
  set((s) => {
    const patch: Partial<AppState> = {};
    for (const c of changes) {
      const coll = { ...((patch[c.table] as Coll<AnyRow>) ?? (s[c.table] as Coll<AnyRow>)) };
      if (c.type === 'delete') delete coll[c.id];
      else {
        const prev = coll[c.row.id];
        // last-write-wins: ignorar versiones más antiguas que llegan tarde.
        if (prev && prev.updated_at > c.row.updated_at) continue;
        coll[c.row.id] = c.row;
      }
      (patch as Record<string, unknown>)[c.table] = coll;
    }
    return patch;
  });
  scheduleCache();
}

function snapshot(): Snapshot {
  const s = get();
  const out = {} as Snapshot;
  for (const t of TABLES) (out[t] as AnyRow[]) = Object.values(s[t] as Coll<AnyRow>);
  return out;
}

function loadSnapshot(snap: Snapshot) {
  const patch: Partial<AppState> = {};
  for (const t of TABLES) (patch as Record<string, unknown>)[t] = toColl(snap[t] as AnyRow[]);
  set(patch);
}

function scheduleCache() {
  if (cacheTimer) clearTimeout(cacheTimer);
  cacheTimer = setTimeout(() => {
    const id = get().userId;
    if (id) void idbSet(`cache:${id}`, snapshot());
    set({ pending: backend?.pendingOps() ?? 0 });
  }, 600);
}

/* --------------------------------------------------------------- lifecycle */

export async function startSession(b: Backend, email: string | null) {
  stopSession();
  backend = b;
  set({ ...initial, backendKind: b.kind, userId: b.userId, email, sync: b.kind === 'local' ? 'local' : 'connecting' });

  // 1) Arranque instantáneo desde la caché del dispositivo (sin pantallas de carga).
  const cached = await idbGet<Snapshot>(`cache:${b.userId}`);
  if (cached) { loadSnapshot(cached); set({ ready: true }); }

  // 2) Suscripción en tiempo real antes de la carga para no perder cambios intermedios.
  unsub = b.subscribe(
    (c) => { applyChanges([c]); set({ lastSyncAt: Date.now() }); },
    (st) => set({ sync: st, pending: b.pendingOps() }),
    () => void refresh(),
  );

  // 3) Carga autoritativa del servidor.
  await refresh();
  if (!Object.keys(get().rooms).length) await seed();
  renameDefaultRooms();
  set({ ready: true });

  runnerTimer = setInterval(runnerTick, 1000);

  // El servidor necesita tu zona horaria (para ejecutar a TU hora) y tus últimos eventos del calendario.
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (tz && getSettings().timezone !== tz) actions.updateSettings({ timezone: tz });
  if (b.kind === 'cloud') {
    calUnsub = gcal.onEvents((cache) => actions.updateSettings({ calendar_cache: cache }));
    const c = gcal.get().cache;
    if (c && (getSettings().calendar_cache?.fetchedAt ?? 0) < c.fetchedAt) actions.updateSettings({ calendar_cache: c });
  }
}

export async function refresh() {
  if (!backend) return;
  try {
    const snap = await backend.load();
    loadSnapshot(snap);
    set({ lastSyncAt: Date.now(), pending: backend.pendingOps() });
    if (backend.kind === 'cloud' && !backend.pendingOps()) set({ sync: 'synced' });
    scheduleCache();
  } catch (e) {
    console.warn('[sync] no se pudo cargar del servidor; usando caché', e);
    if (backend.kind === 'cloud') set({ sync: 'offline' });
  }
}

export function stopSession() {
  unsub?.(); unsub = null;
  calUnsub?.(); calUnsub = null;
  if (runnerTimer) clearInterval(runnerTimer);
  runnerTimer = null;
  backend = null;
}

export async function signOut() {
  const b = backend;
  stopSession();
  await b?.signOut();
  set({ ...initial });
}

/** ¿Hay datos de antes (modo local) en este dispositivo que se puedan subir a la cuenta? */
export async function localDataSummary(): Promise<{ automations: number; tasks: number } | null> {
  const snap = await idbGet<Snapshot>('local-db');
  if (!snap) return null;
  const automations = snap.automations.filter((a) => a.kind && a.kind !== 'simple').length;
  const tasks = snap.tasks.filter((t) => t.status === 'done').length;
  return automations || tasks ? { automations, tasks } : null;
}

/** Sube a la cuenta los datos que había en este dispositivo antes de iniciar sesión. */
export async function importLocalData(): Promise<number> {
  const userId = get().userId;
  const snap = await idbGet<Snapshot>('local-db');
  if (!snap || !userId || backend?.kind !== 'cloud') return 0;
  const map = <T extends string | null>(id: T): T => (id === null ? id : id === 'local' ? userId : id.replace(/^local:/, `${userId}:`)) as T;
  const t = now();
  const out: Partial<Snapshot> = {
    rooms: snap.rooms.map((r) => ({ ...r, id: map(r.id), user_id: userId, updated_at: t })),
    workers: snap.workers.map((w) => ({ ...w, id: map(w.id), room_id: map(w.room_id), user_id: userId, updated_at: t })),
    automations: snap.automations.filter((a) => a.kind && a.kind !== 'simple')
      .map((a) => ({ ...a, id: map(a.id), worker_id: map(a.worker_id), user_id: userId, updated_at: t })),
    tasks: snap.tasks.filter((x) => !(x.automation_id && !snap.automations.some((a) => a.id === x.automation_id && a.kind && a.kind !== 'simple')))
      .map((x) => ({
        ...x, id: map(x.id), worker_id: map(x.worker_id), automation_id: map(x.automation_id), user_id: userId, updated_at: t,
        notified: true, payload: x.payload ?? null,
        ...(x.status === 'running' ? { status: 'pending' as const, started_at: null } : {}),
      })),
  };
  let n = 0;
  for (const table of ['rooms', 'workers', 'automations', 'tasks'] as const) {
    const rows = (out[table] ?? []) as AnyRow[];
    if (!rows.length) continue;
    applyChanges(rows.map((row) => ({ table, type: 'upsert', row })));
    await backend.upsert(table, rows);
    n += rows.length;
  }
  try { localStorage.setItem('pw-imported', userId); } catch { /* */ }
  return n;
}

/** Salas con el nombre antiguo por defecto → nombre de su temática (las renombradas a mano no se tocan). */
const OLD_DEFAULT_NAMES: Record<Room['kind'], string> = {
  office: 'Oficina', lab: 'Laboratorio', server: 'Sala de servidores', library: 'Biblioteca', lounge: 'Zona de descanso',
};
function renameDefaultRooms() {
  for (const r of Object.values(get().rooms)) {
    if (r.name === OLD_DEFAULT_NAMES[r.kind]) put('rooms', { ...r, name: THEME_NAMES[r.kind] });
  }
}

async function seed() {
  const s = seedSnapshot(get().userId!, now());
  for (const t of TABLES) {
    const rows = s[t] as AnyRow[];
    if (!rows.length) continue;
    applyChanges(rows.map((row) => ({ table: t, type: 'upsert', row })));
    await backend!.insertIfAbsent(t, rows); // ids deterministas → sin duplicados entre dispositivos
  }
}

/* ---------------------------------------------------------------- mutations */

function put<T extends TableName>(table: T, row: RowByTable[T]) {
  const r = { ...row, updated_at: now() } as AnyRow;
  applyChanges([{ table, type: 'upsert', row: r }]);
  void backend?.upsert(table, [r]).then(() => set({ pending: backend?.pendingOps() ?? 0 }));
  return r as RowByTable[T];
}

function remove(table: TableName, id: ID) {
  applyChanges([{ table, type: 'delete', id }]);
  void backend?.remove(table, id);
}

function log(kind: ActivityKind, message: string, worker_id: ID | null = null, task_id: ID | null = null, id: ID = uid()) {
  const t = now();
  const row: Activity = { id, user_id: get().userId!, kind, message, worker_id, task_id, created_at: t, updated_at: t };
  applyChanges([{ table: 'activity', type: 'upsert', row }]);
  void backend?.insertIfAbsent('activity', [row]);
}

const workerName = (id: ID | null) => (id && get().workers[id]?.name) || 'Sin asignar';

export const actions = {
  createTask(input: { title: string; description?: string; worker_id: ID | null; priority: Priority }) {
    const t = now();
    const task = put('tasks', {
      id: uid(), user_id: get().userId!, title: input.title.trim(), description: input.description?.trim() ?? '',
      worker_id: input.worker_id, status: 'pending', priority: input.priority,
      duration_ms: 6000 + (hash(input.title) % 14000), result: null, automation_id: null, payload: null,
      created_at: t, started_at: null, completed_at: null, updated_at: t,
    });
    log('task_created', `Nueva tarea «${task.title}» → ${workerName(task.worker_id)}`, task.worker_id, task.id);
    return task;
  },
  retryTask(id: ID) {
    const t = get().tasks[id];
    if (t) put('tasks', { ...t, status: 'pending', started_at: null, completed_at: null, result: null, payload: t.payload ? { kind: t.payload.kind, config: t.payload.config } : null });
  },
  deleteTask(id: ID) { remove('tasks', id); },
  clearDone() {
    for (const t of Object.values(get().tasks)) if (t.status === 'done') remove('tasks', t.id);
  },
  hireWorker(input: { name: string; role: string; room_id: ID }) {
    const h = hash(input.name + Date.now());
    const w = put('workers', {
      id: uid(), user_id: get().userId!, name: input.name.trim(), role: input.role.trim() || 'Generalista',
      room_id: input.room_id, level: 1, tasks_done: 0,
      look: { hair: h % 7, skin: (h >> 3) % 4, shirt: (h >> 5) % 8, pants: (h >> 8) % 4 },
      updated_at: now(),
    });
    log('worker_hired', `${w.name} se une al equipo (${w.role})`, w.id);
  },
  moveWorker(id: ID, room_id: ID) {
    const w = get().workers[id];
    const room = get().rooms[room_id];
    if (!w || !room || w.room_id === room_id) return;
    put('workers', { ...w, room_id });
    log('worker_moved', `${w.name} se traslada a ${room.name}`, w.id);
  },
  updateWorker(id: ID, patch: Partial<Pick<Worker, 'name' | 'role'>>) {
    const w = get().workers[id];
    if (w) put('workers', { ...w, ...patch });
  },
  fireWorker(id: ID) {
    const w = get().workers[id];
    if (!w) return;
    remove('workers', id);
    log('system', `${w.name} ha dejado el equipo`);
  },
  createAutomation(input: { name: string; kind: AgentKind; config: Record<string, string>; schedule: Schedule; worker_id: ID | null }) {
    const agent = agentByKind(input.kind);
    const runAt = new Date();
    const a = put('automations', {
      id: uid(), user_id: get().userId!, name: input.name.trim() || agent?.name || 'Automatización',
      kind: input.kind, config: input.config, schedule: input.schedule, worker_id: input.worker_id,
      task_title: agent ? agent.title(input.config) : input.name,
      interval_minutes: input.schedule.type === 'interval' ? input.schedule.minutes : 1440,
      enabled: true, last_run_at: null, next_run_at: nextRun(input.schedule, runAt), updated_at: now(),
    });
    log('automation_created', `Automatización «${a.name}» creada`, a.worker_id);
    return a;
  },
  updateAutomation(id: ID, patch: Partial<Pick<Automation, 'name' | 'config' | 'schedule' | 'worker_id'>>) {
    const a = get().automations[id];
    if (!a) return;
    const next = { ...a, ...patch };
    const agent = agentByKind(next.kind);
    if (agent) next.task_title = agent.title(next.config);
    if (patch.schedule) next.next_run_at = nextRun(patch.schedule, new Date(), next.interval_minutes);
    put('automations', next);
  },
  /** Ejecuta ya una automatización (sin esperar a su horario). */
  runAutomationNow(id: ID) {
    const a = get().automations[id];
    if (!a) return;
    const t = now();
    queueAutomationTask(a, `${a.id}@manual-${Date.now()}`, t);
  },
  toggleAutomation(id: ID) {
    const a = get().automations[id];
    if (!a) return;
    const enabled = !a.enabled;
    put('automations', { ...a, enabled, next_run_at: enabled ? nextRun(a.schedule, new Date(), a.interval_minutes) : a.next_run_at });
    log('automation_toggled', `«${a.name}» ${enabled ? 'activada' : 'en pausa'}`, a.worker_id);
  },
  deleteAutomation(id: ID) { remove('automations', id); },
  updateSettings(patch: Partial<Settings>) {
    const s = getSettings();
    put('settings', { ...s, ...patch });
  },
  createRoom(name: string, kind: Room['kind']) {
    const pos = Math.max(-1, ...Object.values(get().rooms).map((r) => r.position)) + 1;
    put('rooms', { id: uid(), user_id: get().userId!, name, kind, position: pos, updated_at: now() });
  },
};

export function getSettings(): Settings {
  const s = get();
  return s.settings[s.userId ?? ''] ?? {
    id: s.userId ?? 'local', user_id: s.userId ?? 'local', display_name: s.email?.split('@')[0] ?? 'Jefe/a',
    quality: 'auto', show_fps: false, reduce_motion: false, show_names: true, timezone: 'Europe/Madrid', calendar_cache: null,
    updated_at: new Date(0).toISOString(),
  };
}
export const useSettings = () => useStore((s) => s.settings[s.userId ?? '']) ?? getSettings();

/* ------------------------------------------------------------------ runner */

const claiming = new Set<ID>();
/** Tareas de IA que ESTE dispositivo está ejecutando ahora mismo. */
const inflight = new Set<ID>();
/** Reintentos locales: no volver a tomar la tarea antes de esta hora. */
const retryAfter = new Map<ID, number>();
const MAX_PARALLEL_AI = 3;
/** Planes del día ya enviados a Google Calendar en esta sesión (la escritura es idempotente). */
const calendarTried = new Set<ID>();
const STALE_MS = 15 * 60_000;
const prioRank: Record<Priority, number> = { high: 0, normal: 1, low: 2 };

function queueAutomationTask(a: Automation, taskId: ID, slot: string) {
  const s = get();
  if (s.tasks[taskId]) return;
  const simple = a.kind === 'simple' || !a.kind; // automatizaciones antiguas: siempre simuladas
  const kind: AgentKind = simple ? 'general' : (a.kind as AgentKind);
  const agent = agentByKind(kind);
  const task: Task = {
    id: taskId, user_id: s.userId!, title: a.task_title, description: `Automatización «${a.name}»`,
    worker_id: a.worker_id, status: 'pending', priority: 'normal',
    duration_ms: kind === 'lead_finder' ? 150_000 : agent ? 60_000 : 6000 + (hash(taskId) % 10000),
    result: null, automation_id: a.id, payload: simple ? null : { kind, config: a.config ?? {} },
    created_at: slot, started_at: null, completed_at: null, updated_at: slot,
  };
  applyChanges([{ table: 'tasks', type: 'upsert', row: task }]);
  void backend?.insertIfAbsent('tasks', [task]);
  log('automation_run', `«${a.name}» en marcha → ${workerName(a.worker_id)}`, a.worker_id, taskId, `${taskId}:run`);
}

/**
 * Motor de trabajo. Se ejecuta en cada dispositivo abierto, pero todas las
 * transiciones son atómicas (UPDATE condicional) o idempotentes (ids
 * deterministas), así que nunca se duplican tareas ni resultados.
 */
async function runnerTick() {
  if (!backend) return;
  const s = get();
  const t = Date.now();

  // 1) Automatizaciones vencidas → una tarea con id determinista por ejecución.
  //    Si la app estuvo cerrada, se ejecuta UNA vez al abrir y se reprograma.
  for (const a of Object.values(s.automations)) {
    if (!a.enabled || Date.parse(a.next_run_at) > t) continue;
    const slot = new Date(a.next_run_at).toISOString(); // misma forma que el servidor → mismo id de tarea
    queueAutomationTask(a, `${a.id}@${slot}`, slot);
    const row = { ...a, last_run_at: slot, next_run_at: nextRun(a.schedule ?? null, new Date(Math.max(t, Date.parse(slot))), a.interval_minutes), updated_at: slot } as Automation;
    applyChanges([{ table: 'automations', type: 'upsert', row }]);
    void backend.upsert('automations', [row]);
  }

  const tasks = Object.values(get().tasks);
  const busy = new Set(tasks.filter((x) => x.status === 'running' && x.worker_id).map((x) => x.worker_id!));

  for (const task of tasks) {
    if (task.status !== 'running' || !task.started_at || claiming.has(task.id) || inflight.has(task.id)) continue;
    const started = Date.parse(task.started_at);
    if (task.payload?.mode === 'ai') {
      // 2a) Tarea de IA abandonada (el dispositivo que la ejecutaba se cerró): devolverla a la cola.
      if (t - started > STALE_MS) {
        claiming.add(task.id);
        void transition(task.id, 'running', { status: 'pending', started_at: null, updated_at: now() }).finally(() => claiming.delete(task.id));
      }
      continue;
    }
    // 2b) Tareas simuladas (sin clave de API): terminan al cumplirse su duración.
    const end = started + task.duration_ms;
    if (end > t) continue;
    claiming.add(task.id);
    const failed = hash(task.id) % 100 < 4;
    const done = new Date(end).toISOString();
    const result = failed ? 'El trabajador no pudo completar la tarea. Puedes reintentarla.'
      : `${generateResult(task)}\n\n_Resultado de ejemplo: activa la IA en Perfil → Inteligencia artificial para que tus trabajadores hagan el trabajo de verdad._`;
    void transition(task.id, 'running', { status: failed ? 'failed' : 'done', completed_at: done, updated_at: now(), result })
      .then((row) => { if (row) finishBookkeeping(task, !failed); })
      .finally(() => claiming.delete(task.id));
  }

  // 2c) Planes del día que hizo el servidor (o otro dispositivo): ponerlos en tu Google Calendar.
  if (gcal.get().connected) {
    const today = new Date().toDateString();
    for (const task of tasks) {
      if (calendarTried.has(task.id) || task.status !== 'done' || task.payload?.kind !== 'daily_assistant') continue;
      if (task.payload.config?.calendarWrite === 'No' || !task.completed_at || new Date(task.completed_at).toDateString() !== today) continue;
      calendarTried.add(task.id);
      void writePlanToCalendar(task);
    }
  }

  // 3) Asignar tareas pendientes a trabajadores libres.
  const workers = Object.values(get().workers);
  const pending = tasks
    .filter((x) => x.status === 'pending' && !claiming.has(x.id) && (retryAfter.get(x.id) ?? 0) <= t
      && (!x.payload?.config?.__retryAt || Date.parse(x.payload.config.__retryAt) <= t))
    .sort((a, b) => prioRank[a.priority] - prioRank[b.priority] || a.created_at.localeCompare(b.created_at));
  for (const task of pending) {
    let wid = task.worker_id;
    if (wid && !get().workers[wid]) wid = null;
    if (!wid) wid = workers.find((w) => !busy.has(w.id))?.id ?? null;
    if (!wid || busy.has(wid)) continue;
    // Las tareas de automatizaciones antiguas (sin plantilla) nunca gastan IA.
    const useAi = aiPrefs.hasKey() && !(task.automation_id && !task.payload);
    const needsAi = !!task.payload && task.payload.kind !== 'general';
    // La cadena de vídeos solo la hace el servidor (necesita ffmpeg/Chromium).
    if (task.payload && SERVER_ONLY_KINDS.includes(task.payload.kind)) continue;
    // En la nube, si este dispositivo no tiene clave, las tareas las hace el servidor 24/7.
    if (!useAi && backend.kind === 'cloud' && !(task.automation_id && !task.payload)) continue;
    if (useAi && inflight.size + claiming.size >= MAX_PARALLEL_AI) break;
    if (useAi && !navigator.onLine) break;
    busy.add(wid);
    claiming.add(task.id);
    const startedAt = now();
    const mode: 'ai' | 'sim' = useAi ? 'ai' : 'sim';
    const payload = { kind: task.payload?.kind ?? 'general', config: task.payload?.config ?? {}, mode };
    if (!useAi && needsAi) {
      // Un agente de IA sin clave no puede trabajar: avisar claramente en lugar de inventar.
      void transition(task.id, 'pending', {
        status: 'failed', worker_id: wid, started_at: startedAt, completed_at: startedAt, updated_at: startedAt, payload,
        result: 'Este agente necesita la IA activada. Añade tu clave de API en Perfil → Inteligencia artificial y pulsa «Reintentar».',
      }).then((row) => { if (row) log('task_failed', `«${task.title}» necesita la IA activada`, wid, task.id, `${task.id}:nokey`); })
        .finally(() => claiming.delete(task.id));
      continue;
    }
    void transition(task.id, 'pending', { status: 'running', worker_id: wid, started_at: startedAt, updated_at: startedAt, payload })
      .then((row) => {
        if (!row) return;
        log('task_started', `${workerName(wid)} empieza «${task.title}»`, wid, task.id, `${task.id}:start:${startedAt}`);
        if (mode === 'ai') void executeAi(row);
      })
      .finally(() => claiming.delete(task.id));
  }
}

function finishBookkeeping(task: Task, ok: boolean, extra = '') {
  const w = task.worker_id ? get().workers[task.worker_id] : null;
  if (ok && w) {
    const tasks_done = w.tasks_done + 1;
    put('workers', { ...w, tasks_done, level: 1 + Math.floor(tasks_done / 5) });
  }
  log(ok ? 'task_done' : 'task_failed', `${w?.name ?? 'Alguien'} ${ok ? 'completó' : 'no pudo completar'} «${task.title}»${extra}`, task.worker_id, task.id, `${task.id}:end:${task.started_at}`);
  if (task.automation_id && backend?.kind === 'local') notify(ok ? `✅ ${task.title}` : `⚠️ ${task.title}`, ok ? `${w?.name ?? 'Tu trabajador'} ha terminado. Ábrelo en PIXEL WORKERS.` : 'No se pudo completar. Ábrelo para ver el motivo.');
}

function agentContext(task: Task): AgentContext {
  const s = get();
  const w = task.worker_id ? s.workers[task.worker_id] : null;
  const all = Object.values(s.tasks);
  return {
    now: new Date(),
    userName: getSettings().display_name,
    workerName: w?.name ?? 'Trabajador',
    workerRole: w?.role ?? 'Asistente',
    pendingTasks: all.filter((x) => (x.status === 'pending' || x.status === 'running') && x.id !== task.id && !x.automation_id)
      .slice(0, 25).map((x) => ({ title: x.title, priority: x.priority, status: x.status })),
    previous: task.automation_id
      ? all.filter((x) => x.automation_id === task.automation_id && x.status === 'done' && x.result && x.id !== task.id && x.payload?.mode === 'ai')
        .sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? '')).slice(0, 3).map((x) => x.result!)
      : [],
  };
}

/** Ejecuta una tarea con Claude y guarda el resultado real. */
async function executeAi(task: Task) {
  if (inflight.has(task.id)) return;
  inflight.add(task.id);
  try {
    const kind = task.payload?.kind ?? 'general';
    const config = task.payload?.config ?? {};
    const agent = agentByKind(kind);
    const ctx = agentContext(task);
    const isDaily = kind === 'daily_assistant';
    if (isDaily && config.calendar !== 'No') {
      const cal = await gcal.eventsForAssistant();
      if (cal) ctx.calendar = { text: eventsToText(cal.events), note: cal.note };
    }
    const res = await runAgent({
      system: systemPrompt(ctx),
      prompt: agent ? agent.prompt(config, ctx) : generalPrompt(task, ctx),
      webSearches: agent ? agent.webSearches(config) : 3,
      effort: agent?.effort ?? 'medium',
    });
    const done = now();
    const row = await transition(task.id, 'running', { status: 'done', completed_at: done, updated_at: done, result: formatResult(res), notified: false });
    if (row) {
      finishBookkeeping(task, true);
      if (isDaily && config.calendarWrite !== 'No') { calendarTried.add(row.id); void writePlanToCalendar(row); }
    }
  } catch (e) {
    const err = e instanceof AiError ? e : new AiError((e as Error).message, true);
    const attempts = (Number(task.payload?.config?.__attempts) || 0) + 1;
    if (err.retryable && attempts < 3) {
      retryAfter.set(task.id, Date.now() + attempts * 2 * 60_000);
      await transition(task.id, 'running', {
        status: 'pending', started_at: null, updated_at: now(),
        payload: { kind: task.payload?.kind ?? 'general', config: { ...(task.payload?.config ?? {}), __attempts: String(attempts), __retryAt: new Date(Date.now() + attempts * 2 * 60_000).toISOString() } },
      });
      log('system', `«${task.title}»: ${err.message}`, task.worker_id, task.id);
    } else {
      const t = now();
      const row = await transition(task.id, 'running', { status: 'failed', completed_at: t, updated_at: t, result: err.message, notified: false });
      if (row) finishBookkeeping(task, false, `: ${err.message}`);
    }
  } finally {
    inflight.delete(task.id);
  }
}

/** Pone el plan del día como evento en Google Calendar (con aviso en el móvil). */
async function writePlanToCalendar(task: Task) {
  const created = new Date(task.created_at);
  const when = created.toDateString() === new Date().toDateString() && created.getTime() > Date.now() - 6 * 3_600_000 ? created : new Date();
  const md = task.result ?? '';
  // Tabla de agenda → líneas «17:30 · Dentista · Notas» (sin cabecera), legibles en el calendario.
  const agenda = section(md, 'Agenda de hoy').split('\n')
    .filter((l) => l.trim().startsWith('|') && !/^\s*\|?\s*:?-{2,}/.test(l))
    .slice(1).map((l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()).filter((c) => c && c !== '—').join(' · '));
  const body = [agenda.length ? `AGENDA\n${agenda.join('\n')}` : '', section(md, 'Prioridades') ? `PRIORIDADES\n${section(md, 'Prioridades')}` : '']
    .filter(Boolean).join('\n\n') || md;
  const r = await gcal.writePlan({
    automationId: task.automation_id ?? task.id, when,
    summary: '📋 Plan del día · PIXEL WORKERS',
    description: `${plainText(body)}\n\nPlan completo: ${location.origin}${location.pathname}`,
  });
  if (r === 'written') log('system', 'Plan del día añadido a tu Google Calendar', task.worker_id, task.id, `${task.id}:gcal`);
  else if (r === 'queued') log('system', 'Plan del día listo para tu Google Calendar: toca «Actualizar calendario» para enviarlo', task.worker_id, task.id, `${task.id}:gcalq`);
}

/** Notificación del sistema (si el usuario la permitió). */
function notify(title: string, body: string) {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const opts = { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: title };
    if (navigator.serviceWorker?.controller) void navigator.serviceWorker.ready.then((r) => r.showNotification(title, opts));
    else new Notification(title, opts);
  } catch { /* sin soporte */ }
}

async function transition(id: ID, from: Task['status'], patch: Partial<Task>) {
  if (!backend) return null;
  const row = await backend.transitionTask(id, from, patch as Record<string, unknown>).catch(() => null);
  if (row) applyChanges([{ table: 'tasks', type: 'upsert', row }]);
  return row as Task | null;
}

export { AGENTS };
