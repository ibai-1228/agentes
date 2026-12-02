import { emptySnapshot, type Snapshot } from './types';

/**
 * Mundo inicial. Los ids son deterministas por usuario: si dos dispositivos
 * arrancan a la vez con la cuenta vacía, insertan exactamente las mismas filas.
 */
export function seedSnapshot(user_id: string, t: string): Snapshot {
  const s = emptySnapshot();
  const id = (x: string) => `${user_id}:${x}`;
  const rooms = [
    ['office', 'Cuartel general'], ['lab', 'Isla de los dinosaurios'], ['server', 'Cueva del murciélago'],
    ['library', 'Escuela de magia'], ['lounge', 'Garaje del tiempo'], ['office', 'Despacho'],
  ] as const;
  s.rooms = rooms.map(([kind, name], i) => ({ id: id(`room-${i}`), user_id, name, kind, position: i, updated_at: t }));
  const workers: [string, string, number][] = [
    ['Ada', 'Asistente personal', 0], ['Bruno', 'Creador de contenido', 3], ['Carla', 'Investigadora comercial', 2],
    ['Dani', 'Productor de vídeo', 4], ['Eva', 'Entrenadora personal', 1], ['Fede', 'Asistente', 5],
  ];
  s.workers = workers.map(([name, role, r], i) => ({
    id: id(`worker-${i}`), user_id, name, role, room_id: id(`room-${r}`), level: 1, tasks_done: 0,
    look: { hair: (i * 3) % 7, skin: i % 4, shirt: (i * 5 + 1) % 8, pants: i % 4 }, updated_at: t,
  }));
  const tasks: [string, number, 'low' | 'normal' | 'high'][] = [
    ['Escribe 3 ideas de publicaciones sobre productividad', 1, 'normal'],
  ];
  s.tasks = tasks.map(([title, w, priority], i) => ({
    id: id(`task-${i}`), user_id, title, description: '', worker_id: id(`worker-${w}`), status: 'pending',
    priority, duration_ms: 9000 + i * 3000, result: null, automation_id: null, payload: null,
    created_at: t, started_at: null, completed_at: null, updated_at: t,
  }));
  s.activity = [{
    id: id('act-welcome'), user_id, kind: 'system', message: '¡Bienvenido/a a PIXEL WORKERS! Tu oficina está lista.',
    worker_id: null, task_id: null, created_at: t, updated_at: t,
  }];
  return s;
}
