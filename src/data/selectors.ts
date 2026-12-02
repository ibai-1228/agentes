import { useMemo } from 'react';
import { useStore } from './store';
import type { Room, Task, Worker } from './types';

export const useRooms = (): Room[] => {
  const rooms = useStore((s) => s.rooms);
  return useMemo(() => Object.values(rooms).sort((a, b) => a.position - b.position), [rooms]);
};
export const useWorkers = (): Worker[] => {
  const w = useStore((s) => s.workers);
  return useMemo(() => Object.values(w).sort((a, b) => a.name.localeCompare(b.name)), [w]);
};
export const useTasks = (): Task[] => {
  const t = useStore((s) => s.tasks);
  return useMemo(() => Object.values(t).sort((a, b) => b.created_at.localeCompare(a.created_at)), [t]);
};
export const useActivity = () => {
  const a = useStore((s) => s.activity);
  return useMemo(() => Object.values(a).sort((x, y) => y.created_at.localeCompare(x.created_at)).slice(0, 150), [a]);
};

export function useStats() {
  const tasks = useTasks();
  return useMemo(() => {
    const today = new Date().toDateString();
    return {
      running: tasks.filter((t) => t.status === 'running').length,
      pending: tasks.filter((t) => t.status === 'pending').length,
      doneToday: tasks.filter((t) => t.status === 'done' && t.completed_at && new Date(t.completed_at).toDateString() === today).length,
    };
  }, [tasks]);
}

export function workerStatus(w: Worker, tasks: Task[]): 'working' | 'queued' | 'idle' {
  if (tasks.some((t) => t.worker_id === w.id && t.status === 'running')) return 'working';
  if (tasks.some((t) => t.worker_id === w.id && t.status === 'pending')) return 'queued';
  return 'idle';
}

export function timeAgo(iso: string, now = Date.now()) {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 45) return 'ahora';
  const m = Math.round(s / 60);
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  return new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'short' });
}
