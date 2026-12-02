// Integración con Google Calendar desde el navegador (Google Identity Services).
// - Lee tus eventos de hoy y los próximos 7 días para el «Asistente personal diario».
// - Escribe el plan del día como evento (con aviso) en tu calendario principal.
// El permiso (token) dura 1 hora y se guarda SOLO en este dispositivo. Renovarlo
// exige un toque del usuario (Google no permite ventanas emergentes automáticas),
// así que si caduca se usan los últimos eventos guardados y las escrituras
// esperan en cola hasta que vuelvas a tocar «Actualizar calendario».
import { useSyncExternalStore } from 'react';
import { hash } from '../data/results';

const SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const KEY = 'pw-gcal';
const BUILT_IN_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) ?? '';

export interface CalEvent { summary: string; start: string; end: string; allDay: boolean; location?: string }
interface PlanWrite { id: string; summary: string; description: string; start: string; end: string }
interface State {
  clientId: string;
  connected: boolean;
  token: string;
  expiresAt: number;
  cache: { fetchedAt: number; events: CalEvent[] } | null;
  pending: PlanWrite[];
  error: string;
  busy: boolean;
}

interface TokenResponse { access_token?: string; expires_in?: number; error?: string; error_description?: string }
interface GisTokenClient { requestAccessToken(o?: { prompt?: string }): void }
interface Gis {
  accounts: { oauth2: {
    initTokenClient(o: { client_id: string; scope: string; callback: (r: TokenResponse) => void; error_callback?: (e: { type: string; message?: string }) => void }): GisTokenClient;
    revoke(token: string, done?: () => void): void;
  } };
}
declare global { interface Window { google?: Gis } }

function load(): State {
  let raw: Partial<State> = {};
  try { raw = JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { /* */ }
  return {
    clientId: raw.clientId || BUILT_IN_CLIENT_ID, connected: !!raw.connected, token: raw.token ?? '', expiresAt: raw.expiresAt ?? 0,
    cache: raw.cache ?? null, pending: raw.pending ?? [], error: '', busy: false,
  };
}

let st = load();
const subs = new Set<() => void>();
function set(p: Partial<State>) {
  st = { ...st, ...p };
  const { clientId, connected, token, expiresAt, cache, pending } = st;
  try { localStorage.setItem(KEY, JSON.stringify({ clientId: clientId === BUILT_IN_CLIENT_ID ? '' : clientId, connected, token, expiresAt, cache, pending })); } catch { /* */ }
  subs.forEach((f) => f());
}

const tokenValid = () => !!st.token && Date.now() < st.expiresAt - 60_000;

/* ------------------------------------------------------------ autorización */

let gisPromise: Promise<Gis> | null = null;
function loadGis(): Promise<Gis> {
  if (window.google?.accounts?.oauth2) return Promise.resolve(window.google);
  gisPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => (window.google ? resolve(window.google) : reject(new Error('Google no cargó')));
    s.onerror = () => { gisPromise = null; reject(new Error('No se pudo cargar el inicio de sesión de Google (¿sin conexión?)')); };
    document.head.appendChild(s);
  });
  return gisPromise;
}

/**
 * Pide el permiso a Google. DEBE llamarse directamente desde un toque/clic del
 * usuario: si la librería ya está cargada, la ventana se abre sin `await` previo
 * (los navegadores bloquean ventanas emergentes que no vienen de un gesto).
 */
function requestToken(prompt: '' | 'consent'): Promise<void> {
  if (!st.clientId) return Promise.reject(new Error('Falta el ID de cliente de Google.'));
  const open = (g: Gis) => new Promise<void>((resolve, reject) => {
    const client = g.accounts.oauth2.initTokenClient({
      client_id: st.clientId,
      scope: SCOPE,
      callback: (r) => {
        if (r.error || !r.access_token) return reject(new Error(r.error_description || r.error || 'Permiso denegado'));
        set({ token: r.access_token, expiresAt: Date.now() + (r.expires_in ?? 3600) * 1000, connected: true, error: '' });
        resolve();
      },
      error_callback: (e) => reject(new Error(e.type === 'popup_closed' ? 'Has cerrado la ventana de Google.' : e.type === 'popup_failed_to_open' ? 'El navegador bloqueó la ventana de Google. Permite ventanas emergentes para esta web.' : e.message || 'Error de Google')),
    });
    client.requestAccessToken({ prompt });
  });
  return window.google?.accounts?.oauth2 ? open(window.google) : loadGis().then(open);
}

async function api(path: string, init: RequestInit = {}) {
  const res = await fetch(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${st.token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  if (res.status === 401) { set({ token: '', expiresAt: 0 }); throw new Error('El permiso de Google ha caducado. Toca «Actualizar calendario».'); }
  return res;
}

/* --------------------------------------------------------------- eventos */

async function fetchEvents(): Promise<CalEvent[]> {
  const from = new Date(); from.setHours(0, 0, 0, 0);
  const to = new Date(from); to.setDate(to.getDate() + 8);
  const q = new URLSearchParams({ timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '60' });
  const res = await api(`?${q}`);
  if (!res.ok) throw new Error(`Google Calendar respondió ${res.status}`);
  const data = await res.json() as { items?: { status?: string; summary?: string; location?: string; id?: string; start?: { date?: string; dateTime?: string }; end?: { date?: string; dateTime?: string } }[] };
  const events = (data.items ?? [])
    .filter((e) => e.status !== 'cancelled' && !e.id?.startsWith('pp')) // sin incluir nuestros propios planes
    .map((e) => ({
      summary: e.summary || '(sin título)', location: e.location,
      start: e.start?.dateTime ?? e.start?.date ?? '', end: e.end?.dateTime ?? e.end?.date ?? '', allDay: !e.start?.dateTime,
    }));
  set({ cache: { fetchedAt: Date.now(), events } });
  return events;
}

async function putPlan(w: PlanWrite) {
  const body = JSON.stringify({
    id: w.id, summary: w.summary, description: w.description,
    start: { dateTime: w.start }, end: { dateTime: w.end },
    transparency: 'transparent', colorId: '5',
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 0 }] },
  });
  let res = await api('', { method: 'POST', body });
  if (res.status === 409) res = await api(`/${w.id}`, { method: 'PUT', body }); // ya existía (otro dispositivo): actualizar
  if (!res.ok) throw new Error(`No se pudo crear el evento (${res.status})`);
}

async function flushPending() {
  while (st.pending.length && tokenValid()) {
    await putPlan(st.pending[0]);
    set({ pending: st.pending.slice(1) });
  }
}

/* --------------------------------------------------------------- API pública */

export const gcal = {
  get: () => st,
  tokenValid,
  hasClientId: () => !!st.clientId,
  builtInClientId: () => !!BUILT_IN_CLIENT_ID,
  setClientId: (id: string) => set({ clientId: id.trim() || BUILT_IN_CLIENT_ID, error: '' }),
  /** Precarga la librería de Google para que el botón abra la ventana al instante. */
  preload: () => { if (st.connected || st.clientId) void loadGis().catch(() => {}); },

  /** Conectar / renovar permiso + actualizar eventos + enviar planes pendientes. Llamar desde un clic. */
  async connect(): Promise<void> {
    set({ busy: true, error: '' });
    try {
      await requestToken(st.connected ? '' : 'consent');
      await fetchEvents();
      await flushPending();
    } catch (e) {
      set({ error: (e as Error).message });
      throw e;
    } finally { set({ busy: false }); }
  },

  /** Eventos para el asistente: frescos si hay permiso, si no los últimos guardados. */
  async eventsForAssistant(): Promise<{ events: CalEvent[]; note: string } | null> {
    if (!st.connected) return null;
    if (tokenValid()) {
      try { return { events: await fetchEvents(), note: '' }; } catch { /* usar caché */ }
    }
    if (!st.cache) return { events: [], note: 'No se han podido leer los eventos del calendario (permiso caducado).' };
    const h = Math.round((Date.now() - st.cache.fetchedAt) / 3_600_000);
    return { events: st.cache.events, note: h >= 1 ? `Eventos del calendario leídos hace ${h} h; puede haber cambios recientes.` : '' };
  },

  /** Pone el plan del día en Google Calendar (o lo deja en cola si el permiso caducó). */
  async writePlan(o: { automationId: string; when: Date; summary: string; description: string }) {
    if (!st.connected) return 'off' as const;
    const day = `${o.when.getFullYear()}${String(o.when.getMonth() + 1).padStart(2, '0')}${String(o.when.getDate()).padStart(2, '0')}`;
    const w: PlanWrite = {
      id: `pp${day}${hash(o.automationId).toString(32)}`, // id determinista (base32hex): un plan por día y automatización
      summary: o.summary, description: o.description.slice(0, 6000),
      start: o.when.toISOString(), end: new Date(o.when.getTime() + 15 * 60_000).toISOString(),
    };
    set({ pending: [...st.pending.filter((p) => p.id !== w.id), w] });
    if (!tokenValid()) return 'queued' as const;
    try { await flushPending(); return 'written' as const; } catch (e) { set({ error: (e as Error).message }); return 'queued' as const; }
  },

  disconnect() {
    try { if (st.token) window.google?.accounts.oauth2.revoke(st.token); } catch { /* */ }
    set({ connected: false, token: '', expiresAt: 0, cache: null, pending: [], error: '' });
  },
};

/** Texto de eventos para el prompt del asistente. */
export function eventsToText(events: CalEvent[]) {
  if (!events.length) return '(ningún evento en los próximos 7 días)';
  const fmtDay = (d: Date) => d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'short' });
  const fmtH = (d: Date) => d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  return events.map((e) => {
    const s = new Date(e.allDay ? `${e.start}T00:00:00` : e.start);
    const t = e.allDay ? 'todo el día' : `${fmtH(s)}–${fmtH(new Date(e.end))}`;
    return `- ${fmtDay(s)}, ${t}: ${e.summary}${e.location ? ` (${e.location})` : ''}`;
  }).join('\n');
}

export function useGcal() {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => st);
}

/** ¿Conviene pedir al usuario que toque «Actualizar calendario»? */
export function needsRefresh(s: State) {
  if (!s.connected) return false;
  const tokenOk = !!s.token && Date.now() < s.expiresAt - 60_000;
  if (tokenOk) return false;
  return s.pending.length > 0 || !s.cache || Date.now() - s.cache.fetchedAt > 3 * 3_600_000;
}
