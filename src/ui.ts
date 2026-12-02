import { create } from 'zustand';
import type { ID } from './data/types';

export type Section = 'map' | 'workers' | 'tasks' | 'automations' | 'history' | 'settings';
export type MobileTab = 'home' | 'rooms' | 'activity' | 'profile';
export type Sheet = null | { kind: 'new-task'; workerId?: ID | null } | { kind: 'worker'; id: ID } | { kind: 'workers' }
  | { kind: 'automations' } | { kind: 'task'; id: ID } | { kind: 'hire' };

interface UI {
  section: Section;
  tab: MobileTab;
  roomId: ID | null;
  selectedWorkerId: ID | null;
  sheet: Sheet;
  fullscreen: boolean;
  toast: string | null;
  /** Móvil: trabajador a localizar al abrir la pestaña Habitaciones. */
  pendingLocate: ID | null;
}

const params = new URLSearchParams(location.search);
export const useUI = create<UI>(() => ({
  section: 'map',
  tab: params.get('tab') === 'activity' ? 'activity' : 'home',
  roomId: null,
  selectedWorkerId: null,
  sheet: params.get('task') ? { kind: 'task', id: params.get('task')! } : params.get('action') === 'new-task' ? { kind: 'new-task' } : null,
  fullscreen: false,
  toast: null,
  pendingLocate: null,
}));

export const ui = {
  set: useUI.setState,
  openSheet: (sheet: Sheet) => useUI.setState({ sheet }),
  closeSheet: () => useUI.setState({ sheet: null }),
  selectWorker: (id: ID | null) => useUI.setState({ selectedWorkerId: id }),
  toast(msg: string) {
    useUI.setState({ toast: msg });
    clearTimeout((ui as { _t?: number })._t);
    (ui as { _t?: number })._t = window.setTimeout(() => useUI.setState({ toast: null }), 2600);
  },
};
