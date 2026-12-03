export type ID = string;

export type TableName = 'rooms' | 'workers' | 'tasks' | 'automations' | 'activity' | 'settings';

interface Row {
  id: ID;
  user_id: string;
  /** ISO. Se usa para resolver conflictos entre dispositivos (last-write-wins). */
  updated_at: string;
}

export type RoomKind = 'office' | 'lab' | 'server' | 'library' | 'lounge';

export interface Room extends Row {
  name: string;
  kind: RoomKind;
  position: number;
}

export type WorkerStatus = 'idle' | 'working' | 'resting';

export interface Worker extends Row {
  name: string;
  role: string;
  room_id: ID;
  /** Índices de paleta para la apariencia pixel art. */
  look: { hair: number; skin: number; shirt: number; pants: number };
  level: number;
  tasks_done: number;
}

export type TaskStatus = 'pending' | 'running' | 'done' | 'failed';
export type Priority = 'low' | 'normal' | 'high';

/** Tipos de agente de IA (plantillas de automatización). 'general' = tarea libre. */
export type AgentKind = 'daily_assistant' | 'content_creator' | 'lead_finder' | 'video_creator' | 'training_planner' | 'general'
  // Cadena «Fábrica de vídeos TikTok» (solo la ejecuta el servidor): ideas → guion → vídeo
  | 'tiktok_factory' | 'chain_script' | 'chain_render';

/** Tipos de tarea que solo puede hacer el servidor (necesitan ffmpeg/Chromium o encadenan trabajadores). */
export const SERVER_ONLY_KINDS: AgentKind[] = ['tiktok_factory', 'chain_script', 'chain_render'];

export interface TaskPayload {
  kind: AgentKind;
  config: Record<string, string>;
  /** Fijado al empezar: 'ai' = Claude real, 'sim' = resultado de ejemplo (sin clave de API). */
  mode?: 'ai' | 'sim';
}

export type Schedule =
  | { type: 'daily'; time: string }                  // "08:00"
  | { type: 'weekly'; time: string; weekday: number } // 0 = domingo
  | { type: 'interval'; minutes: number }
  | { type: 'manual' };

export interface Task extends Row {
  title: string;
  description: string;
  worker_id: ID | null;
  status: TaskStatus;
  priority: Priority;
  duration_ms: number;
  result: string | null;
  automation_id: ID | null;
  payload: TaskPayload | null;
  /** El servidor ya envió la notificación push de esta tarea. */
  notified?: boolean;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface Automation extends Row {
  name: string;
  /** Plantilla de agente; 'simple' = automatización antigua sin IA. */
  kind: AgentKind | 'simple';
  config: Record<string, string>;
  schedule: Schedule | null;
  task_title: string;
  worker_id: ID | null;
  interval_minutes: number;
  enabled: boolean;
  last_run_at: string | null;
  next_run_at: string;
}

export type ActivityKind =
  | 'task_created' | 'task_started' | 'task_done' | 'task_failed'
  | 'worker_hired' | 'worker_moved' | 'automation_created' | 'automation_run'
  | 'automation_toggled' | 'system';

export interface Activity extends Row {
  kind: ActivityKind;
  message: string;
  worker_id: ID | null;
  task_id: ID | null;
  created_at: string;
}

export type Quality = 'auto' | 'high' | 'low';

export interface Settings extends Row {
  display_name: string;
  quality: Quality;
  show_fps: boolean;
  reduce_motion: boolean;
  show_names: boolean;
  /** Zona horaria IANA del usuario (para que el servidor ejecute a SU hora). */
  timezone?: string;
  /** Últimos eventos de Google Calendar, para que el servidor prepare el plan con todo cerrado. */
  /** Clave pública de notificaciones push (generada en tu dispositivo). */
  vapid_public?: string | null;
  calendar_cache?: { fetchedAt: number; events: { summary: string; start: string; end: string; allDay: boolean; location?: string }[] } | null;
}

export interface RowByTable {
  rooms: Room;
  workers: Worker;
  tasks: Task;
  automations: Automation;
  activity: Activity;
  settings: Settings;
}

export type AnyRow = RowByTable[TableName];

export type Snapshot = { [T in TableName]: RowByTable[T][] };

export type Change =
  | { table: TableName; type: 'upsert'; row: AnyRow }
  | { table: TableName; type: 'delete'; id: ID };

export const TABLES: TableName[] = ['rooms', 'workers', 'tasks', 'automations', 'activity', 'settings'];

export const emptySnapshot = (): Snapshot => ({
  rooms: [], workers: [], tasks: [], automations: [], activity: [], settings: [],
});
