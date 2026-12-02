import { create } from 'zustand';
import { idbGet, idbSet } from './idb';
import type { Backend, SyncState } from './backends/backend';
import { generateResult, hash } from './results';
import { seedSnapshot } from './seed';
import {
  TABLES, type Activity, type ActivityKind, type AnyRow, type Automation, type Change, type ID,
  type Priority, type Room, type RowByTable, type Settings, type Snapshot, type TableName, type Task, type Worker,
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
  set({ ready: true });

  runnerTimer = setInterval(runnerTick, 1000);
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
      duration_ms: 6000 + (hash(input.title) % 14000), result: null, automation_id: null,
      created_at: t, started_at: null, completed_at: null, updated_at: t,
    });
    log('task_created', `Nueva tarea «${task.title}» → ${workerName(task.worker_id)}`, task.worker_id, task.id);
    return task;
  },
  retryTask(id: ID) {
    const t = get().tasks[id];
    if (t) put('tasks', { ...t, status: 'pending', started_at: null, completed_at: null, result: null });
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
  createAutomation(input: { name: string; task_title: string; worker_id: ID | null; interval_minutes: number }) {
    const a = put('automations', {
      id: uid(), user_id: get().userId!, ...input, enabled: true, last_run_at: null,
      next_run_at: new Date(Date.now() + 5000).toISOString(), updated_at: now(),
    });
    log('automation_created', `Automatización «${a.name}» cada ${a.interval_minutes} min`, a.worker_id);
  },
  toggleAutomation(id: ID) {
    const a = get().automations[id];
    if (!a) return;
    const enabled = !a.enabled;
    put('automations', { ...a, enabled, next_run_at: enabled ? new Date(Date.now() + 5000).toISOString() : a.next_run_at });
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
    quality: 'auto', show_fps: false, reduce_motion: false, show_names: true, updated_at: new Date(0).toISOString(),
  };
}
export const useSettings = () => useStore((s) => s.settings[s.userId ?? '']) ?? getSettings();

/* ------------------------------------------------------------------ runner */

const claiming = new Set<ID>();
const prioRank: Record<Priority, number> = { high: 0, normal: 1, low: 2 };

/**
 * Motor de trabajo. Se ejecuta en cada dispositivo abierto, pero todas las
 * transiciones son atómicas (UPDATE condicional) o idempotentes (ids
 * deterministas), así que nunca se duplican tareas ni resultados.
 */
async function runnerTick() {
  if (!backend) return;
  const s = get();
  const t = Date.now();

  // 1) Automatizaciones vencidas → generan una tarea con id determinista.
  for (const a of Object.values(s.automations)) {
    if (!a.enabled || Date.parse(a.next_run_at) > t) continue;
    const slot = a.next_run_at;
    const taskId = `${a.id}@${slot}`;
    if (!s.tasks[taskId]) {
      const task: Task = {
        id: taskId, user_id: s.userId!, title: a.task_title, description: `Generada por «${a.name}»`,
        worker_id: a.worker_id, status: 'pending', priority: 'normal', duration_ms: 6000 + (hash(taskId) % 10000),
        result: null, automation_id: a.id, created_at: slot, started_at: null, completed_at: null, updated_at: slot,
      };
      applyChanges([{ table: 'tasks', type: 'upsert', row: task }]);
      void backend.insertIfAbsent('tasks', [task]);
      log('automation_run', `«${a.name}» ejecutada → ${workerName(a.worker_id)}`, a.worker_id, taskId, `${taskId}:run`);
    }
    let next = Date.parse(slot) + a.interval_minutes * 60_000;
    if (next <= t) next = t + a.interval_minutes * 60_000;
    const nextIso = new Date(next).toISOString();
    const row = { ...a, last_run_at: slot, next_run_at: nextIso, updated_at: slot } as Automation;
    applyChanges([{ table: 'automations', type: 'upsert', row }]);
    void backend.upsert('automations', [row]);
  }

  const tasks = Object.values(get().tasks);
  const busy = new Set(tasks.filter((x) => x.status === 'running' && x.worker_id).map((x) => x.worker_id!));

  // 2) Tareas en curso que han terminado.
  for (const task of tasks) {
    if (task.status !== 'running' || !task.started_at || claiming.has(task.id)) continue;
    const end = Date.parse(task.started_at) + task.duration_ms;
    if (end > t) continue;
    claiming.add(task.id);
    const failed = hash(task.id) % 100 < 4;
    const done = new Date(end).toISOString();
    void transition(task.id, 'running', {
      status: failed ? 'failed' : 'done', completed_at: done, updated_at: now(),
      result: failed ? 'El trabajador no pudo completar la tarea. Puedes reintentarla.' : generateResult(task),
    }).then((row) => {
      claiming.delete(task.id);
      if (!row) return;
      const w = task.worker_id ? get().workers[task.worker_id] : null;
      if (!failed && w) {
        const tasks_done = w.tasks_done + 1;
        put('workers', { ...w, tasks_done, level: 1 + Math.floor(tasks_done / 5) });
      }
      log(failed ? 'task_failed' : 'task_done', `${w?.name ?? 'Alguien'} ${failed ? 'no pudo completar' : 'completó'} «${task.title}»`, task.worker_id, task.id, `${task.id}:end`);
    });
  }

  // 3) Asignar tareas pendientes a trabajadores libres.
  const workers = Object.values(get().workers);
  const pending = tasks
    .filter((x) => x.status === 'pending' && !claiming.has(x.id))
    .sort((a, b) => prioRank[a.priority] - prioRank[b.priority] || a.created_at.localeCompare(b.created_at));
  for (const task of pending) {
    let wid = task.worker_id;
    if (wid && !get().workers[wid]) wid = null;
    if (!wid) wid = workers.find((w) => !busy.has(w.id))?.id ?? null;
    if (!wid || busy.has(wid)) continue;
    busy.add(wid);
    claiming.add(task.id);
    const startedAt = now();
    void transition(task.id, 'pending', { status: 'running', worker_id: wid, started_at: startedAt, updated_at: startedAt })
      .then((row) => { if (row) log('task_started', `${workerName(wid)} empieza «${task.title}»`, wid, task.id, `${task.id}:start`); })
      .finally(() => claiming.delete(task.id));
  }
}

async function transition(id: ID, from: Task['status'], patch: Partial<Task>) {
  if (!backend) return null;
  const row = await backend.transitionTask(id, from, patch as Record<string, unknown>).catch(() => null);
  if (row) applyChanges([{ table: 'tasks', type: 'upsert', row }]);
  return row as Task | null;
}
