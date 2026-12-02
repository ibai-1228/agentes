import { emptySnapshot, type Snapshot } from './types';

/**
 * Mundo inicial. Los ids son deterministas por usuario: si dos dispositivos
 * arrancan a la vez con la cuenta vacía, insertan exactamente las mismas filas.
 */
export function seedSnapshot(user_id: string, t: string): Snapshot {
  const s = emptySnapshot();
  const id = (x: string) => `${user_id}:${x}`;
  const rooms = [
    ['office', 'Oficina'], ['lab', 'Laboratorio'], ['server', 'Sala de servidores'],
    ['library', 'Biblioteca'], ['lounge', 'Zona de descanso'], ['office', 'Despacho'],
  ] as const;
  s.rooms = rooms.map(([kind, name], i) => ({ id: id(`room-${i}`), user_id, name, kind, position: i, updated_at: t }));
  const workers: [string, string, number][] = [
    ['Ada', 'Analista de datos', 0], ['Bruno', 'Redactor', 0], ['Carla', 'Investigadora', 1],
    ['Dani', 'Técnico de sistemas', 2], ['Eva', 'Documentalista', 3], ['Fede', 'Asistente', 4],
  ];
  s.workers = workers.map(([name, role, r], i) => ({
    id: id(`worker-${i}`), user_id, name, role, room_id: id(`room-${r}`), level: 1, tasks_done: 0,
    look: { hair: (i * 3) % 7, skin: i % 4, shirt: (i * 5 + 1) % 8, pants: i % 4 }, updated_at: t,
  }));
  const tasks: [string, number, 'low' | 'normal' | 'high'][] = [
    ['Preparar informe semanal', 0, 'high'], ['Responder correos pendientes', 1, 'normal'],
    ['Limpiar hoja de datos de clientes', 0, 'normal'], ['Análisis SEO de la web', 2, 'low'],
  ];
  s.tasks = tasks.map(([title, w, priority], i) => ({
    id: id(`task-${i}`), user_id, title, description: '', worker_id: id(`worker-${w}`), status: 'pending',
    priority, duration_ms: 9000 + i * 3000, result: null, automation_id: null,
    created_at: t, started_at: null, completed_at: null, updated_at: t,
  }));
  s.automations = [{
    id: id('auto-0'), user_id, name: 'Copia de seguridad', task_title: 'Copia de seguridad diaria',
    worker_id: id('worker-3'), interval_minutes: 60, enabled: true, last_run_at: null,
    next_run_at: new Date(Date.parse(t) + 20_000).toISOString(), updated_at: t,
  }];
  s.activity = [{
    id: id('act-welcome'), user_id, kind: 'system', message: '¡Bienvenido/a a PIXEL WORKERS! Tu oficina está lista.',
    worker_id: null, task_id: null, created_at: t, updated_at: t,
  }];
  return s;
}
