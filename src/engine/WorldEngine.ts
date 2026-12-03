import type { AgentKind, Automation, ID, Quality, Room, RoomKind, Task, Worker } from '../data/types';
import { P } from './palette';
import { drawExterior, nightLevel, roomFx } from './fx';
import {
  CH, CW, FRAME, LANES, PASSAGE_X, ROOM_COLORS, ROOM_H, ROOM_W, characterAtlas, type Doors, deskSlots, roomCanvas, serverLeds, silhouetteAtlas,
  type DeskSlot, type Dir,
} from './sprites';

export type ViewMode = 'world' | 'room';

export interface EngineCallbacks {
  onSelectWorker?: (id: ID | null) => void;
  onSelectRoom?: (id: ID) => void;
  /** Solo en modo habitación: la habitación centrada ha cambiado (deslizar). */
  onRoomChange?: (id: ID) => void;
}

export interface EngineData {
  rooms: Room[];
  workers: Worker[];
  tasks: Task[];
  automations: Automation[];
  quality: Quality;
  showNames: boolean;
  showFps: boolean;
  reduceMotion: boolean;
  selectedWorkerId: ID | null;
}

/** Punto de una ruta: sala + coordenadas locales (los cambios de sala son puertas). */
interface PathPt { r: ID; x: number; y: number }
interface Spot { roomId: ID; slot: DeskSlot }

interface Actor {
  id: ID;
  roomId: ID;
  x: number; y: number; // pies, coordenadas locales de la sala actual
  path: PathPt[];
  dir: Dir;
  animT: number;
  wait: number;
  seated: boolean;
  /** Su sala y escritorio de siempre. */
  home: { roomId: ID; slot: DeskSlot | null };
  /** Dónde tiene que trabajar ahora (estación de su sección) o null si está libre. */
  job: Spot | null;
  /** Dónde está sentado. */
  seat: Spot | null;
  bubbleT: number;
  bubbleOk: boolean;
  /** Tiene tarea en cola esperando al servidor: ya está en su puesto, esperando. */
  waiting: boolean;
}

/** Cada tipo de agente trabaja en su sección temática. */
export const AGENT_ROOM_KIND: Partial<Record<AgentKind, RoomKind>> = {
  daily_assistant: 'office', content_creator: 'library', lead_finder: 'server', video_creator: 'lounge', training_planner: 'lab',
  // cadena de vídeos: ideas en la escuela de magia, guion en el garaje, montaje en el cuartel general
  tiktok_factory: 'library', chain_script: 'lounge', chain_render: 'office',
};
type Dir4 = 'n' | 's' | 'e' | 'w';
const EXIT: Record<Dir4, [number, number, number]> = { // x, y, carril
  e: [ROOM_W - 2, LANES[1], 1], w: [2, LANES[1], 1], s: [PASSAGE_X, ROOM_H - 2, 2], n: [PASSAGE_X, 6, 0],
};
const ENTRY: Record<Dir4, [number, number]> = { e: [2, LANES[1]], w: [ROOM_W - 2, LANES[1]], s: [PASSAGE_X, 6], n: [PASSAGE_X, ROOM_H - 2] };
const laneOf = (y: number) => LANES.reduce((bi, l, i) => (Math.abs(l - y) < Math.abs(LANES[bi] - y) ? i : bi), 0);
/** Ruta dentro de una sala por los carriles y el pasillo central. */
function localPath(fx: number, fy: number, tx: number, ty: number, tLane: number): [number, number][] {
  const cl = laneOf(fy);
  const pts: [number, number][] = [];
  if (Math.abs(fy - LANES[cl]) > 0.5) pts.push([fx, LANES[cl]]);
  if (cl !== tLane) pts.push([PASSAGE_X, LANES[cl]], [PASSAGE_X, LANES[tLane]]);
  pts.push([tx, LANES[tLane]]);
  if (Math.abs(ty - LANES[tLane]) > 0.5) pts.push([tx, ty]);
  return pts;
}

const MARGIN = 56; // jardín alrededor del edificio (las salas van pegadas)
const SPEED = 26; // px/s
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Evita ligaduras fi/fl de la fuente pixel (el canvas no permite desactivarlas). */
const noLig = (s: string) => s.replace(/f(?=[ilt])/g, 'f\u200C');

/**
 * Motor del mundo pixel art sobre Canvas 2D.
 * Optimizaciones:
 *  - Habitaciones pre-renderizadas a 1× (una imagen por sala); por fotograma
 *    solo se dibujan personajes y efectos.
 *  - Recorte (culling) de habitaciones/personajes fuera de cámara.
 *  - Resolución interna adaptativa (DPR limitado a 2, baja si caen los FPS).
 *  - Bucle detenido cuando el lienzo no es visible o la pestaña está oculta.
 *  - Escala entera al reposar la cámara → píxeles nítidos sin parpadeo.
 */
export class WorldEngine {
  private ctx: CanvasRenderingContext2D;
  private data: EngineData = {
    rooms: [], workers: [], tasks: [], automations: [], quality: 'auto', showNames: true, showFps: false, reduceMotion: false, selectedWorkerId: null,
  };
  private actors = new Map<ID, Actor>();
  private origins = new Map<ID, { x: number; y: number }>();
  private cells = new Map<ID, { c: number; r: number }>();
  private cellRoom = new Map<string, ID>();
  /** Estación (sala + escritorio) de cada automatización. */
  private stations = new Map<ID, Spot>();
  private night = nightLevel();
  private minuteTick = 0;
  private worldW = ROOM_W;
  private worldH = ROOM_H;
  private mode: ViewMode = 'world';
  private focusId: ID | null = null;

  // cámara (centro en coordenadas del mundo + zoom = px CSS por px del mundo)
  private cam = { x: 0, y: 0, z: 2 };
  private target = { x: 0, y: 0, z: 2 };
  private camAnimating = false;
  private settleTimer = 0;

  private vw = 1; private vh = 1; // tamaño CSS
  private rs = 1; // resolución interna (px de dispositivo por px CSS)
  private maxRs = 2;

  private raf = 0;
  private last = 0;
  private time = 0;
  private visible = true;
  private frameSkip = false;
  private fpsAcc = 0; private fpsN = 0; private fps = 60; private slowStreak = 0;

  private pointers = new Map<number, { x: number; y: number; sx: number; sy: number; t: number }>();
  private dragging = false;
  private pinch: { d: number; mx: number; my: number } | null = null;
  private lastTap = 0;
  private velX = 0;

  private ro: ResizeObserver;
  private io: IntersectionObserver;
  private disposers: (() => void)[] = [];

  constructor(private canvas: HTMLCanvasElement, private cb: EngineCallbacks = {}) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.io = new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; this.kick(); });
    this.io.observe(canvas);
    this.bindInput();
    const onVis = () => this.kick();
    document.addEventListener('visibilitychange', onVis);
    this.disposers.push(() => document.removeEventListener('visibilitychange', onVis));
    this.resize();
    this.kick();
  }

  /* ------------------------------------------------------------ API pública */

  setData(d: Partial<EngineData>) {
    const prevRooms = this.data.rooms;
    this.data = { ...this.data, ...d };
    if (d.quality) this.applyQuality();
    if (d.rooms && (d.rooms.length !== prevRooms.length || d.rooms.some((r, i) => r.id !== prevRooms[i]?.id))) {
      this.layout();
      this.fit(false);
    }
    if (d.workers || d.tasks) this.syncActors();
  }

  setMode(mode: ViewMode, focusId: ID | null = null) {
    const changed = mode !== this.mode;
    this.mode = mode;
    this.focusId = focusId ?? this.focusId ?? this.data.rooms[0]?.id ?? null;
    if (changed) { this.layout(); this.fit(false); }
  }

  focusRoom(id: ID, animate = true) {
    this.focusId = id;
    const o = this.origins.get(id);
    if (!o) return;
    const z = this.fitZoomFor(ROOM_W, ROOM_H, this.mode === 'room' ? 8 : 40);
    this.goTo(o.x + ROOM_W / 2, o.y + ROOM_H / 2, z, animate);
  }

  focusWorker(id: ID) {
    const a = this.actors.get(id);
    const o = a && this.origins.get(a.roomId);
    if (!a || !o) return;
    if (this.mode === 'room') { this.focusRoom(a.roomId); this.cb.onRoomChange?.(a.roomId); return; }
    this.goTo(o.x + a.x, o.y + a.y - 10, Math.max(this.cam.z, this.fitZoomFor(ROOM_W, ROOM_H, 40)), true);
  }

  fit(animate = true) {
    if (this.mode === 'room' && this.focusId) return this.focusRoom(this.focusId, animate);
    const z = this.fitZoomFor(this.worldW, this.worldH, 24);
    this.goTo(this.worldW / 2, this.worldH / 2, z, animate);
  }

  zoomBy(f: number, sx = this.vw / 2, sy = this.vh / 2) {
    this.zoomAt(this.target.z * f, sx, sy);
    this.scheduleSettle();
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect(); this.io.disconnect();
    this.disposers.forEach((d) => d());
  }

  /* ---------------------------------------------------------------- layout */

  private layout() {
    const rooms = this.data.rooms;
    this.origins.clear();
    if (!rooms.length) return;
    let cols: number;
    if (this.mode === 'room') cols = rooms.length; // tira horizontal → carrusel
    else {
      // columnas que maximizan el tamaño de las salas en el viewport actual
      let best = 1, bestZ = 0;
      for (let c = 1; c <= rooms.length; c++) {
        const rws = Math.ceil(rooms.length / c);
        const z = Math.min(this.vw / (c * ROOM_W + MARGIN * 2), this.vh / (rws * ROOM_H + MARGIN * 2));
        if (z > bestZ + 1e-6) { bestZ = z; best = c; }
      }
      cols = best;
    }
    this.cells.clear(); this.cellRoom.clear();
    rooms.forEach((r, i) => {
      const c = i % cols, rw = Math.floor(i / cols);
      this.origins.set(r.id, { x: MARGIN + c * ROOM_W, y: MARGIN + rw * ROOM_H });
      this.cells.set(r.id, { c, r: rw });
      this.cellRoom.set(`${c},${rw}`, r.id);
    });
    this.worldW = MARGIN * 2 + cols * ROOM_W;
    this.worldH = MARGIN * 2 + Math.ceil(rooms.length / cols) * ROOM_H;
    // Las rutas en curso dependían de la distribución anterior: replanificar.
    for (const a of this.actors.values()) a.path = [];
  }

  private neighbor(id: ID, d: Dir4): ID | undefined {
    const p = this.cells.get(id);
    if (!p) return undefined;
    const [dc, dr] = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }[d];
    return this.cellRoom.get(`${p.c + dc},${p.r + dr}`);
  }

  private doors(id: ID): Doors {
    return { n: !!this.neighbor(id, 'n'), s: !!this.neighbor(id, 's'), e: !!this.neighbor(id, 'e'), w: !!this.neighbor(id, 'w') };
  }

  /** Secuencia de puertas para ir de una sala a otra (búsqueda en anchura). */
  private roomRoute(from: ID, to: ID): [Dir4, ID][] | null {
    if (from === to) return [];
    const prev = new Map<ID, [ID, Dir4]>();
    const q = [from];
    const seen = new Set([from]);
    while (q.length) {
      const cur = q.shift()!;
      for (const d of ['e', 'w', 's', 'n'] as Dir4[]) {
        const nb = this.neighbor(cur, d);
        if (!nb || seen.has(nb)) continue;
        seen.add(nb); prev.set(nb, [cur, d]); q.push(nb);
        if (nb === to) {
          const out: [Dir4, ID][] = [];
          for (let x: ID = to; x !== from; x = prev.get(x)![0]) out.unshift([prev.get(x)![1], x]);
          return out;
        }
      }
    }
    return null;
  }

  /** Planifica la ruta de un personaje hasta un punto de cualquier sala, cruzando puertas. */
  private planTo(a: Actor, roomId: ID, tx: number, ty: number, lane: number) {
    let chain = this.roomRoute(a.roomId, roomId);
    if (!chain) { a.roomId = roomId; a.x = PASSAGE_X; a.y = LANES[2]; chain = []; }
    const pts: PathPt[] = [];
    let cur = { r: a.roomId, x: a.x, y: a.y };
    for (const [d, next] of chain) {
      const [ex, ey, el] = EXIT[d];
      for (const [x, y] of localPath(cur.x, cur.y, ex, ey, el)) pts.push({ r: cur.r, x, y });
      const [nx, ny] = ENTRY[d];
      pts.push({ r: next, x: nx, y: ny });
      cur = { r: next, x: nx, y: ny };
    }
    for (const [x, y] of localPath(cur.x, cur.y, tx, ty, lane)) pts.push({ r: cur.r, x, y });
    a.path = pts;
  }

  private fitZoomFor(w: number, h: number, margin: number) {
    return Math.max(0.25, Math.min((this.vw - margin * 2) / w, (this.vh - margin * 2) / h));
  }

  private resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const wasW = this.vw;
    this.vw = rect.width; this.vh = rect.height;
    this.applyQuality();
    if (this.mode === 'world' && Math.abs(wasW - this.vw) > 1) this.layout();
    this.fit(false);
    this.kick();
  }

  private applyQuality() {
    const dpr = window.devicePixelRatio || 1;
    const q = this.data.quality;
    const cap = q === 'low' ? 1 : q === 'high' ? 3 : this.maxRs;
    this.rs = Math.min(dpr, cap);
    this.frameSkip = q === 'low';
    const w = Math.round(this.vw * this.rs), h = Math.round(this.vh * this.rs);
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
  }

  /* --------------------------------------------------------------- cámara */

  private goTo(x: number, y: number, z: number, animate: boolean) {
    this.target = { x, y, z: this.snapZoom(z) };
    if (!animate || this.data.reduceMotion) this.cam = { ...this.target };
    this.camAnimating = true;
    this.kick();
  }

  /** Escala efectiva entera (≥1) → píxeles nítidos y uniformes. */
  private snapZoom(z: number) {
    const eff = z * this.rs;
    // ≥3×: enteros (nítido); 2–3×: medios; <2× (pantallas DPR 1): cuartos para no desperdiciar espacio
    const step = eff >= 3 ? 1 : eff >= 2 ? 0.5 : 0.25;
    const snapped = Math.max(0.25, Math.floor(eff / step + 0.02) * step);
    return snapped / this.rs;
  }

  private zoomLimits() {
    const min = Math.min(this.fitZoomFor(this.worldW, this.worldH, 24), this.fitZoomFor(ROOM_W, ROOM_H, 8)) * 0.8;
    return [min, 12] as const;
  }

  private zoomAt(z: number, sx: number, sy: number) {
    const [mn, mx] = this.zoomLimits();
    z = clamp(z, mn, mx);
    const wx = this.cam.x + (sx - this.vw / 2) / this.cam.z;
    const wy = this.cam.y + (sy - this.vh / 2) / this.cam.z;
    this.cam.z = z;
    this.cam.x = wx - (sx - this.vw / 2) / z;
    this.cam.y = wy - (sy - this.vh / 2) / z;
    this.target = { ...this.cam };
    this.clampCam();
    this.kick();
  }

  private clampCam() {
    const hw = this.vw / 2 / this.cam.z, hh = this.vh / 2 / this.cam.z;
    const fx = (min: number, max: number, v: number, h: number) => (max - min < h * 2 ? (min + max) / 2 : clamp(v, min + h - 40, max - h + 40));
    this.cam.x = fx(0, this.worldW, this.cam.x, hw);
    this.cam.y = fx(0, this.worldH, this.cam.y, hh);
    this.target.x = this.cam.x; this.target.y = this.cam.y;
  }

  private scheduleSettle() {
    clearTimeout(this.settleTimer);
    this.settleTimer = window.setTimeout(() => {
      this.target.z = this.snapZoom(this.cam.z);
      this.camAnimating = true;
      this.kick();
    }, 180);
  }

  private atRoomFitZoom() {
    return this.mode === 'room' && this.cam.z <= this.fitZoomFor(ROOM_W, ROOM_H, 8) * 1.08;
  }

  private snapToNearestRoom() {
    // carrusel: elegir sala según posición y velocidad del dedo
    const rooms = this.data.rooms;
    const cur = Math.max(0, rooms.findIndex((r) => r.id === this.focusId));
    const o = this.origins.get(rooms[cur]?.id);
    if (!o) return;
    const moved = this.cam.x - (o.x + ROOM_W / 2); // px del mundo arrastrados
    const flick = Math.abs(this.velX) > 120;
    let dir = 0;
    if (moved > ROOM_W * 0.2 || (flick && this.velX < 0)) dir = 1;
    else if (moved < -ROOM_W * 0.2 || (flick && this.velX > 0)) dir = -1;
    const best = rooms[clamp(cur + dir, 0, rooms.length - 1)];
    if (!best) return;
    if (best.id !== this.focusId) this.cb.onRoomChange?.(best.id);
    this.focusRoom(best.id);
  }

  /* ---------------------------------------------------------------- input */

  private toLocal(e: { clientX: number; clientY: number }) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private screenToWorld(sx: number, sy: number) {
    return { x: this.cam.x + (sx - this.vw / 2) / this.cam.z, y: this.cam.y + (sy - this.vh / 2) / this.cam.z };
  }

  private bindInput() {
    const c = this.canvas;
    const on = <K extends keyof HTMLElementEventMap>(t: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => {
      c.addEventListener(t, f as EventListener, o);
      this.disposers.push(() => c.removeEventListener(t, f as EventListener));
    };

    on('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      const p = this.toLocal(e);
      this.pointers.set(e.pointerId, { ...p, sx: p.x, sy: p.y, t: performance.now() });
      this.camAnimating = false;
      this.target = { ...this.cam };
      this.velX = 0;
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
        this.dragging = true;
      }
    });

    on('pointermove', (e) => {
      const ptr = this.pointers.get(e.pointerId);
      const p = this.toLocal(e);
      if (!ptr) { this.canvas.style.cursor = this.hitWorker(p.x, p.y) ? 'pointer' : 'grab'; return; }
      const dx = p.x - ptr.x, dy = p.y - ptr.y;
      ptr.x = p.x; ptr.y = p.y;
      if (this.pinch && this.pointers.size >= 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        this.cam.x -= (mx - this.pinch.mx) / this.cam.z;
        this.cam.y -= (my - this.pinch.my) / this.cam.z;
        this.zoomAt(this.cam.z * (d / this.pinch.d), mx, my);
        this.pinch = { d, mx, my };
        return;
      }
      if (!this.dragging && Math.hypot(p.x - ptr.sx, p.y - ptr.sy) > 6) this.dragging = true;
      if (!this.dragging) return;
      this.canvas.style.cursor = 'grabbing';
      const roomSwipe = this.atRoomFitZoom();
      this.cam.x -= dx / this.cam.z;
      if (!roomSwipe) this.cam.y -= dy / this.cam.z;
      this.velX = this.velX * 0.6 + (dx / this.cam.z) * 0.4 * 60;
      if (!roomSwipe) this.clampCam(); else this.target = { ...this.cam };
      this.kick();
    });

    const end = (e: PointerEvent) => {
      const ptr = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2 && this.pinch) { this.pinch = null; this.scheduleSettle(); }
      if (!ptr) return;
      if (this.pointers.size === 0) {
        const wasDrag = this.dragging;
        this.dragging = false;
        this.canvas.style.cursor = 'grab';
        if (this.mode === 'room' && this.atRoomFitZoom() && wasDrag) this.snapToNearestRoom();
        else if (!wasDrag && e.type === 'pointerup') this.tap(ptr.x, ptr.y);
      }
    };
    on('pointerup', end);
    on('pointercancel', end);

    on('wheel', (e) => {
      e.preventDefault();
      const p = this.toLocal(e);
      const k = e.ctrlKey ? 0.01 : 0.0015; // pellizco de trackpad llega como ctrl+wheel
      this.zoomAt(this.cam.z * Math.exp(-e.deltaY * k), p.x, p.y);
      this.scheduleSettle();
    }, { passive: false });

    on('keydown', (e) => {
      const step = 40 / this.cam.z;
      const k = e.key;
      if (k === 'ArrowLeft') this.cam.x -= step; else if (k === 'ArrowRight') this.cam.x += step;
      else if (k === 'ArrowUp') this.cam.y -= step; else if (k === 'ArrowDown') this.cam.y += step;
      else if (k === '+' || k === '=') return this.zoomBy(1.25);
      else if (k === '-') return this.zoomBy(0.8);
      else if (k === '0') return this.fit();
      else if (k === 'Escape') return this.cb.onSelectWorker?.(null);
      else return;
      e.preventDefault();
      this.clampCam(); this.kick();
    });
  }

  private tap(sx: number, sy: number) {
    const now = performance.now();
    const dbl = now - this.lastTap < 300;
    this.lastTap = now;
    const hit = this.hitWorker(sx, sy);
    if (hit) { this.cb.onSelectWorker?.(hit); return; }
    const w = this.screenToWorld(sx, sy);
    const room = this.data.rooms.find((r) => {
      const o = this.origins.get(r.id)!;
      return w.x >= o.x && w.x < o.x + ROOM_W && w.y >= o.y && w.y < o.y + ROOM_H;
    });
    if (dbl) {
      // doble toque: acercar a ese punto / volver a encuadrar
      if (this.mode === 'room' && !this.atRoomFitZoom()) return this.fit();
      if (this.mode === 'world' && room && this.cam.z >= this.fitZoomFor(ROOM_W, ROOM_H, 40) * 0.95) return this.fit();
      if (this.mode === 'world' && room) return this.focusRoom(room.id);
      this.zoomAt(this.cam.z * 2, sx, sy); this.scheduleSettle();
      return;
    }
    this.cb.onSelectWorker?.(null);
    if (room) this.cb.onSelectRoom?.(room.id);
  }

  private hitWorker(sx: number, sy: number): ID | null {
    const w = this.screenToWorld(sx, sy);
    const pad = Math.max(0, 10 / this.cam.z - 2); // objetivo táctil mínimo ~40px
    let best: ID | null = null, by = -Infinity;
    for (const a of this.actors.values()) {
      const o = this.origins.get(a.roomId);
      if (!o) continue;
      const x = o.x + a.x, y = o.y + a.y;
      const top = y - CH;
      if (w.x >= x - CW / 2 - pad && w.x <= x + CW / 2 + pad && w.y >= top - pad && w.y <= y + pad && y > by) { by = y; best = a.id; }
    }
    return best;
  }

  /* --------------------------------------------------------------- actores */

  private syncActors() {
    const running = new Map<ID, Task>();
    for (const t of this.data.tasks) if (t.status === 'running' && t.worker_id) running.set(t.worker_id, t);
    // Tareas en cola (p. ej. esperando al servidor): el trabajador ya va a su puesto.
    const queued = new Map<ID, Task>();
    for (const t of this.data.tasks) if (t.status === 'pending' && t.worker_id && !running.has(t.worker_id) && !queued.has(t.worker_id)) queued.set(t.worker_id, t);
    const roomById = new Map(this.data.rooms.map((r) => [r.id, r]));
    const firstOfKind = new Map<RoomKind, Room>();
    for (const r of this.data.rooms) if (!firstOfKind.has(r.kind)) firstOfKind.set(r.kind, r);
    const workerById = new Map(this.data.workers.map((w) => [w.id, w]));

    // Estaciones: cada automatización tiene su escritorio en la sala de su sección.
    this.stations.clear();
    const perRoom = new Map<ID, Automation[]>();
    for (const au of [...this.data.automations].sort((a, b) => a.id.localeCompare(b.id))) {
      const kindRoom = AGENT_ROOM_KIND[au.kind as AgentKind];
      const room = (kindRoom && firstOfKind.get(kindRoom)) || (au.worker_id ? roomById.get(workerById.get(au.worker_id)?.room_id ?? '') : undefined);
      if (!room || !this.origins.has(room.id)) continue;
      (perRoom.get(room.id) ?? perRoom.set(room.id, []).get(room.id)!).push(au);
    }
    for (const [roomId, list] of perRoom) {
      const slots = deskSlots(roomById.get(roomId)!.kind);
      list.forEach((au, i) => this.stations.set(au.id, { roomId, slot: slots[i % slots.length] }));
    }

    // Casa de cada trabajador (su sala y un escritorio, empezando por el final para no chocar con estaciones).
    const seen = new Set<ID>();
    const byRoom = new Map<ID, Worker[]>();
    for (const w of this.data.workers) {
      if (!this.origins.has(w.room_id)) continue;
      (byRoom.get(w.room_id) ?? byRoom.set(w.room_id, []).get(w.room_id)!).push(w);
    }
    for (const [roomId, ws] of byRoom) {
      const slots = deskSlots(roomById.get(roomId)!.kind);
      ws.sort((a, b) => a.id.localeCompare(b.id));
      ws.forEach((w, i) => {
        seen.add(w.id);
        const homeSlot = slots.length ? slots[slots.length - 1 - (i % slots.length)] : null;
        let a = this.actors.get(w.id);
        if (!a) {
          const lane = Math.floor(Math.random() * 3);
          a = {
            id: w.id, roomId, x: 20 + Math.random() * 150, y: LANES[lane], path: [], dir: 'down',
            animT: Math.random() * 10, wait: Math.random() * 2, seated: false,
            home: { roomId, slot: homeSlot }, job: null, seat: null, bubbleT: 0, bubbleOk: true, waiting: false,
          };
          this.actors.set(w.id, a);
        }
        if (a.home.roomId !== roomId) a.path = []; // se ha mudado: irá andando a su nueva sala
        a.home = { roomId, slot: homeSlot };
        const task = running.get(w.id) ?? queued.get(w.id);
        a.waiting = !running.has(w.id) && !!task;
        // Cada paso de una cadena se hace en la sala de su sección.
        const stepRoom = task?.payload ? AGENT_ROOM_KIND[task.payload.kind] : undefined;
        const stepRoomObj = stepRoom ? firstOfKind.get(stepRoom) : undefined;
        const station = task?.automation_id ? this.stations.get(task.automation_id) : undefined;
        const job: Spot | null = !task ? null
          : stepRoomObj && station?.roomId !== stepRoomObj.id
            ? { roomId: stepRoomObj.id, slot: deskSlots(stepRoomObj.kind)[(w.id.length + i) % deskSlots(stepRoomObj.kind).length] }
            : station || (homeSlot ? { roomId, slot: homeSlot } : null);
        if (a.job && !job) {
          const last = this.data.tasks.find((t) => t.worker_id === w.id && (t.status === 'done' || t.status === 'failed') && t.completed_at && Date.now() - Date.parse(t.completed_at) < 10_000);
          if (last) { a.bubbleT = 3; a.bubbleOk = last.status === 'done'; }
        }
        const changed = (a.job?.roomId !== job?.roomId) || (a.job?.slot !== job?.slot);
        a.job = job;
        if (changed) { a.path = []; a.wait = 0; }
      });
    }
    for (const id of [...this.actors.keys()]) if (!seen.has(id)) this.actors.delete(id);
    this.kick();
  }

  private updateActors(dt: number) {
    const rm = this.data.reduceMotion;
    for (const a of this.actors.values()) {
      a.animT += dt;
      if (a.bubbleT > 0) a.bubbleT -= dt;

      if (a.seated) {
        if (a.job && a.seat && a.job.roomId === a.seat.roomId && a.job.slot === a.seat.slot) continue;
        // levantarse
        const s0 = a.seat!;
        a.seated = false; a.seat = null; a.roomId = s0.roomId;
        a.x = s0.slot.seatX; a.y = LANES[s0.slot.lane]; a.path = [];
      }

      if (a.path.length) {
        const p = a.path[0];
        if (p.r !== a.roomId) { a.roomId = p.r; a.x = p.x; a.y = p.y; a.path.shift(); continue; } // cruzar una puerta
        const dx = p.x - a.x, dy = p.y - a.y;
        const d = Math.hypot(dx, dy);
        const step = SPEED * (a.job ? 1.35 : 1) * dt; // con trabajo van más deprisa
        if (d <= step) { a.x = p.x; a.y = p.y; a.path.shift(); }
        else { a.x += (dx / d) * step; a.y += (dy / d) * step; }
        a.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
        continue;
      }

      if (a.job) {
        const { roomId, slot } = a.job;
        if (a.roomId === roomId && Math.abs(a.x - slot.seatX) < 1 && Math.abs(a.y - slot.seatY) < 1) { a.seated = true; a.seat = a.job; continue; }
        if (rm) { a.roomId = roomId; a.x = slot.seatX; a.y = slot.seatY; a.seated = true; a.seat = a.job; continue; }
        this.planTo(a, roomId, slot.seatX, slot.seatY, slot.lane);
        continue;
      }

      // Libre: pasear por su sala y, de vez en cuando, visitar otra sección.
      a.dir = 'down';
      a.wait -= dt;
      if (a.wait > 0) continue;
      if (rm) { if (a.roomId !== a.home.roomId) { a.roomId = a.home.roomId; a.x = 20 + Math.random() * 150; a.y = LANES[1]; } continue; }
      const lane = Math.floor(Math.random() * LANES.length);
      const x = 14 + Math.random() * 164;
      if (a.roomId !== a.home.roomId) {
        this.planTo(a, a.home.roomId, x, LANES[lane], lane);
        a.wait = 2 + Math.random() * 4;
      } else if (Math.random() < 0.18 && this.data.rooms.length > 1) {
        const others = this.data.rooms.filter((r) => r.id !== a.roomId && this.origins.has(r.id));
        const visit = others[Math.floor(Math.random() * others.length)];
        this.planTo(a, visit.id, x, LANES[lane], lane);
        a.wait = 5 + Math.random() * 6; // se queda un rato de visita
      } else {
        this.planTo(a, a.roomId, x, LANES[lane], lane);
        a.wait = 2 + Math.random() * 5;
      }
    }
  }

  /* ---------------------------------------------------------------- bucle */

  /** Arranca el bucle si estaba parado. */
  kick() {
    if (this.raf || !this.visible || document.hidden) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (t: number) => {
    this.raf = 0;
    if (!this.visible || document.hidden) return; // pausa total: 0% CPU
    const dt = Math.min(0.1, (t - this.last) / 1000);
    this.last = t;
    this.time += dt;
    this.measure(dt);

    // cámara suave
    if (this.camAnimating && !this.dragging && !this.pinch) {
      const k = 1 - Math.pow(0.0001, dt);
      this.cam.x += (this.target.x - this.cam.x) * k;
      this.cam.y += (this.target.y - this.cam.y) * k;
      this.cam.z += (this.target.z - this.cam.z) * k;
      if (Math.abs(this.target.x - this.cam.x) < 0.05 && Math.abs(this.target.y - this.cam.y) < 0.05 && Math.abs(this.target.z - this.cam.z) < 0.001) {
        this.cam = { ...this.target }; this.camAnimating = false;
      }
    }
    this.updateActors(dt);
    if (!this.frameSkip || Math.round(this.time * 60) % 2 === 0) this.render();
    this.raf = requestAnimationFrame(this.frame);
  };

  /** Calidad automática: si el dispositivo no llega a ~45 fps, bajar resolución. */
  private measure(dt: number) {
    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc < 1) return;
    this.fps = this.fpsN / this.fpsAcc;
    this.fpsAcc = 0; this.fpsN = 0;
    if (this.data.quality !== 'auto') return;
    if (this.fps < 45 && this.rs > 1) {
      if (++this.slowStreak >= 2) { this.maxRs = Math.max(1, this.rs - 0.5); this.applyQuality(); this.slowStreak = 0; }
    } else this.slowStreak = 0;
  }

  private render() {
    const g = this.ctx;
    const { cam, rs } = this;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = P.ink;
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);

    const s = cam.z * rs;
    const ox = Math.round(this.canvas.width / 2 - cam.x * s);
    const oy = Math.round(this.canvas.height / 2 - cam.y * s);
    g.setTransform(s, 0, 0, s, ox, oy);
    g.imageSmoothingEnabled = false;

    const vx0 = cam.x - this.vw / 2 / cam.z, vx1 = cam.x + this.vw / 2 / cam.z;
    const vy0 = cam.y - this.vh / 2 / cam.z, vy1 = cam.y + this.vh / 2 / cam.z;
    const visibleRooms: Room[] = [];
    const blink = Math.floor(this.time * 4);

    // Exterior: jardín, caminos, árboles y farolas (con día/noche según tu hora).
    if (this.minuteTick !== Math.floor(Date.now() / 60_000)) { this.minuteTick = Math.floor(Date.now() / 60_000); this.night = nightLevel(); }
    const cols = Math.max(1, ...[...this.cells.values()].map((c) => c.c + 1));
    const rowsN = Math.max(1, ...[...this.cells.values()].map((c) => c.r + 1));
    drawExterior(g, { x0: vx0, y0: vy0, x1: vx1, y1: vy1 }, { x: MARGIN, y: MARGIN, w: cols * ROOM_W, h: rowsN * ROOM_H }, this.night);

    for (const r of this.data.rooms) {
      const o = this.origins.get(r.id)!;
      if (o.x > vx1 || o.x + ROOM_W < vx0 || o.y > vy1 || o.y + ROOM_H < vy0) continue; // culling
      visibleRooms.push(r);
      g.drawImage(roomCanvas(r, this.doors(r.id)), o.x, o.y);
      if (!this.data.reduceMotion) roomFx(g, r.kind, o.x, o.y, this.time, this.night);
      serverLeds(r.kind).forEach(([lx, ly], i) => {
        g.fillStyle = (blink + i * 7) % 5 === 0 ? P.red : (blink + i) % 3 ? P.lime : '#1f5f2f';
        g.fillRect(o.x + lx, o.y + ly, 2, 1);
      });
    }

    // Título grande de cada sección, en el suelo y por debajo de los personajes.
    const bigTitles = ROOM_W * cam.z >= (this.mode === 'room' ? 220 : 340);
    if (bigTitles) {
      g.setTransform(rs, 0, 0, rs, 0, 0);
      g.imageSmoothingEnabled = true;
      g.textBaseline = 'middle';
      const toScreen = (wx: number, wy: number) => [(ox / rs) + wx * cam.z, (oy / rs) + wy * cam.z];
      const ts = Math.round(clamp(ROOM_W * cam.z * 0.07, 16, 44));
      g.font = `700 ${ts}px "Pixelify Sans", system-ui, sans-serif`;
      g.textAlign = 'center';
      for (const r of visibleRooms) {
        const o = this.origins.get(r.id)!;
        const [sx, sy] = toScreen(o.x + ROOM_W / 2, o.y + 54);
        const name = noLig(r.name.toUpperCase());
        g.fillStyle = 'rgba(10,11,20,0.55)';
        g.fillText(name, Math.round(sx + 2), Math.round(sy + 3));
        g.fillStyle = 'rgba(244,244,244,0.92)';
        g.fillText(name, Math.round(sx), Math.round(sy));
        const tw = g.measureText(name).width;
        g.fillStyle = ROOM_COLORS[r.kind];
        g.fillRect(Math.round(sx - tw / 2), Math.round(sy + ts * 0.62), Math.round(tw), Math.max(2, Math.round(ts / 10)));
      }
      g.setTransform(s, 0, 0, s, ox, oy);
      g.imageSmoothingEnabled = false;
    }
    const visibleIds = new Set(visibleRooms.map((r) => r.id));
    const actors = [...this.actors.values()].filter((a) => visibleIds.has(a.roomId)).sort((a, b) => a.y - b.y);
    const running = new Map<ID, Task>();
    for (const t of this.data.tasks) if (t.status === 'running' && t.worker_id) running.set(t.worker_id, t);
    const workersById = new Map(this.data.workers.map((w) => [w.id, w]));
    const now = Date.now();

    for (const a of actors) {
      const w = workersById.get(a.id);
      if (!w) continue;
      const o = this.origins.get(a.roomId)!;
      const x = Math.round(o.x + a.x - CW / 2), y = Math.round(o.y + a.y - CH);
      const atlas = characterAtlas(w);
      const sel = this.data.selectedWorkerId === a.id;
      if (a.seated && a.seat) {
        // pantalla encendida + personaje sentado (medio cuerpo detrás de la mesa)
        g.fillStyle = Math.floor(this.time * 3) % 2 ? P.cyan : P.sky;
        g.fillRect(o.x + a.seat.slot.x + 3, o.y + a.seat.slot.y - 7, 9, 6);
        const f = Math.floor(a.animT * 6) % 2 ? FRAME.typeA : FRAME.typeB;
        const top = Math.round(o.y + a.seat.slot.y - 13);
        if (sel) this.outline(g, w, f, x, top, 13);
        g.drawImage(atlas, f * CW, 0, CW, 13, x, top, CW, 13);
      } else {
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(x + 2, y + CH - 1, CW - 4, 2);
        const moving = a.path.length > 0;
        const f = FRAME[a.dir] + (moving ? Math.floor(a.animT * 8) % 4 : 0);
        const bob = !moving && Math.floor(a.animT * 1.5) % 2 ? 1 : 0;
        if (sel) this.outline(g, w, f, x, y + bob, CH - bob);
        g.drawImage(atlas, f * CW, 0, CW, CH - bob, x, y + bob, CW, CH - bob);
      }
      const headY = a.seated && a.seat ? o.y + a.seat.slot.y - 13 : y;
      const task = running.get(a.id);
      if (task?.started_at) {
        const p = clamp((now - Date.parse(task.started_at)) / task.duration_ms, 0, 0.95);
        g.fillStyle = P.ink; g.fillRect(x - 2, headY - 6, 16, 4);
        g.fillStyle = P.night; g.fillRect(x - 1, headY - 5, 14, 2);
        g.fillStyle = P.lime; g.fillRect(x - 1, headY - 5, Math.round(14 * p), 2);
      }
      if (a.waiting && a.seated && !task) {
        const by = headY - 12, dots = Math.floor(this.time * 2) % 4;
        g.fillStyle = P.ink; g.fillRect(x - 1, by, 14, 8);
        g.fillStyle = P.white; g.fillRect(x, by + 1, 12, 6);
        g.fillStyle = P.slate; for (let i = 0; i < dots; i++) g.fillRect(x + 2 + i * 3, by + 3, 2, 2);
      }
      if (a.bubbleT > 0) {
        const by = headY - 14 - (a.bubbleT > 2.6 ? Math.round((a.bubbleT - 2.6) * 10) : 0);
        g.fillStyle = P.ink; g.fillRect(x + 1, by, 10, 9); g.fillRect(x + 5, by + 9, 2, 2);
        g.fillStyle = P.white; g.fillRect(x + 2, by + 1, 8, 7);
        g.fillStyle = a.bubbleOk ? P.green : P.red;
        if (a.bubbleOk) { g.fillRect(x + 3, by + 4, 2, 2); g.fillRect(x + 5, by + 5, 1, 2); g.fillRect(x + 6, by + 3, 1, 3); g.fillRect(x + 7, by + 2, 1, 2); }
        else { g.fillRect(x + 5, by + 2, 2, 3); g.fillRect(x + 5, by + 6, 2, 1); }
      }
      if (sel) {
        const ay = headY - (task ? 14 : 8) - (Math.floor(this.time * 3) % 2);
        g.fillStyle = P.yellow; g.fillRect(x + 3, ay, 6, 2); g.fillRect(x + 4, ay + 2, 4, 1); g.fillRect(x + 5, ay + 3, 2, 1);
      }
    }

    // ---- capa de texto en espacio de pantalla (nítida a cualquier zoom)
    g.setTransform(rs, 0, 0, rs, 0, 0);
    g.imageSmoothingEnabled = true;
    g.textBaseline = 'middle';
    const toScreen = (wx: number, wy: number) => [(ox / rs) + wx * cam.z, (oy / rs) + wy * cam.z];
    const labelSize = Math.round(clamp(cam.z * 4.2, 10, 15));

    this.drawStations(g, toScreen, visibleRooms, workersById, now);

    g.font = `600 ${labelSize}px "Pixelify Sans", system-ui, sans-serif`;
    for (const r of this.mode === 'world' && !bigTitles ? visibleRooms : []) {
      const o = this.origins.get(r.id)!;
      const [sx, sy] = toScreen(o.x + ROOM_W / 2, o.y);
      const name = noLig(r.name);
      const tw = g.measureText(name).width;
      if (tw + 16 > ROOM_W * cam.z) continue; // no cabe: no tapar la sala
      const h = labelSize + 8;
      g.fillStyle = 'rgba(26,28,44,0.88)';
      g.fillRect(Math.round(sx - tw / 2 - 8), Math.round(sy - h / 2), Math.round(tw + 16), h);
      g.fillStyle = ROOM_COLORS[r.kind];
      g.fillRect(Math.round(sx - tw / 2 - 8), Math.round(sy + h / 2 - 2), Math.round(tw + 16), 2);
      g.fillStyle = P.yellow;
      g.textAlign = 'center';
      g.fillText(name, Math.round(sx), Math.round(sy + 1));
    }
    if (this.data.showNames && cam.z >= 1.6) {
      const ns = Math.round(clamp(cam.z * 3.2, 10, 13));
      g.font = `500 ${ns}px "Pixelify Sans", system-ui, sans-serif`;
      g.textAlign = 'center';
      for (const a of actors) {
        const w = workersById.get(a.id);
        const o = this.origins.get(a.roomId)!;
        if (!w) continue;
        const feetY = a.seated && a.seat ? o.y + a.seat.slot.y + 14 : o.y + a.y;
        const [sx, sy] = toScreen(o.x + a.x, feetY);
        const nm = noLig(w.name);
        const tw = g.measureText(nm).width;
        g.fillStyle = 'rgba(26,28,44,0.75)';
        g.fillRect(Math.round(sx - tw / 2 - 4), Math.round(sy + 2), Math.round(tw + 8), ns + 4);
        g.fillStyle = this.data.selectedWorkerId === a.id ? P.yellow : P.white;
        g.fillText(nm, Math.round(sx), Math.round(sy + 4 + ns / 2));
      }
    }
    if (this.data.showFps) {
      g.font = '12px ui-monospace, monospace';
      g.textAlign = 'left';
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(6, 6, 150, 20);
      g.fillStyle = P.lime;
      g.fillText(`${this.fps.toFixed(0)} fps · ${rs}x · ${actors.length}/${this.actors.size}`, 12, 16);
    }
  }

  /**
   * Estaciones de trabajo: un cartel por automatización junto al escritorio del
   * trabajador que la hace, con su nombre, nivel (sube con cada ejecución
   * completada) y una barra de progreso mientras trabaja.
   */
  private drawStations(
    g: CanvasRenderingContext2D, toScreen: (x: number, y: number) => number[],
    visibleRooms: Room[], _workersById: Map<ID, Worker>, now: number,
  ) {
    if (this.cam.z < 1.3 || !this.data.automations.length) return;
    const visible = new Set(visibleRooms.map((r) => r.id));
    const doneBy = new Map<ID, number>();
    const runningBy = new Map<ID, Task>();
    for (const t of this.data.tasks) {
      if (!t.automation_id) continue;
      if (t.status === 'done') doneBy.set(t.automation_id, (doneBy.get(t.automation_id) ?? 0) + 1);
      if (t.status === 'running') runningBy.set(t.automation_id, t);
    }
    const fs = Math.round(clamp(this.cam.z * 3.3, 9, 14));
    const pad = Math.round(fs * 0.5);
    const stackCount = new Map<string, number>();
    const placed: [number, number, number, number][] = [];
    const hits = (x: number, y: number, w: number, h: number) => placed.some(([a, b, c, d]) => x < a + c + 4 && a < x + w + 4 && y < b + d + 4 && b < y + h + 4);
    for (const a of this.data.automations) {
      const st = this.stations.get(a.id);
      if (!st || !visible.has(st.roomId)) continue;
      const o = this.origins.get(st.roomId)!;
      const skey = `${st.roomId}:${st.slot.x}:${st.slot.y}`;
      const k = stackCount.get(skey) ?? 0;
      stackCount.set(skey, k + 1);
      const done = doneBy.get(a.id) ?? 0;
      const level = 1 + Math.floor(done / 3);
      const run = runningBy.get(a.id);
      const progress = run?.started_at ? clamp((now - Date.parse(run.started_at)) / run.duration_ms, 0, 0.95) : (done % 3) / 3;

      g.font = `600 ${fs}px "Pixelify Sans", system-ui, sans-serif`;
      const name = noLig(a.name.length > 22 ? `${a.name.slice(0, 21)}…` : a.name);
      const badge = `NV ${level}`;
      const nameW = g.measureText(name).width;
      g.font = `700 ${fs - 1}px "Pixelify Sans", system-ui, sans-serif`;
      const badgeW = g.measureText(badge).width + pad * 1.4;
      const w2 = Math.round(Math.max(nameW + pad * 3, badgeW + fs * 5) + pad);
      const h2 = Math.round(fs * 2.9 + pad);
      const [cx, cy] = toScreen(o.x + st.slot.x + 14, o.y + st.slot.y + 17);
      const [rl, , rr] = [...toScreen(o.x + 4, 0), ...toScreen(o.x + ROOM_W - 4, 0)];
      const x = Math.round(clamp(cx - w2 / 2, rl, Math.max(rl, rr - w2)));
      const nameGap = this.data.showNames ? Math.round(clamp(this.cam.z * 3.2, 10, 13)) + 10 : 2; // no tapar el nombre del trabajador
      let y = Math.round(cy + nameGap + k * (h2 + 4));
      for (let guard = 0; guard < 12 && hits(x, y, w2, h2); guard++) y += h2 + 4; // apilar si choca con otro cartel
      placed.push([x, y, w2, h2]);

      g.fillStyle = 'rgba(16,18,34,0.9)'; g.fillRect(x, y, w2, h2);
      g.strokeStyle = run ? P.lime : '#3d4570'; g.lineWidth = 2; g.strokeRect(x + 1, y + 1, w2 - 2, h2 - 2);
      // estado + nombre
      g.fillStyle = !a.enabled ? P.slate : run ? P.lime : P.sky;
      g.fillRect(x + pad, Math.round(y + pad + fs * 0.5 - 3), 6, 6);
      g.font = `600 ${fs}px "Pixelify Sans", system-ui, sans-serif`;
      g.textAlign = 'left'; g.textBaseline = 'middle';
      g.fillStyle = a.enabled ? P.cyan : P.silver;
      g.fillText(name, x + pad + 10, Math.round(y + pad + fs * 0.55));
      // nivel
      const by = Math.round(y + pad + fs * 1.25);
      g.fillStyle = P.yellow; g.fillRect(x + pad, by, Math.round(badgeW), fs + 2);
      g.font = `700 ${fs - 1}px "Pixelify Sans", system-ui, sans-serif`;
      g.fillStyle = P.ink; g.fillText(badge, x + pad + pad * 0.7, by + (fs + 2) / 2 + 1);
      // barra
      const bx = Math.round(x + pad * 2 + badgeW), bw = Math.max(10, x + w2 - pad - bx), bh = Math.max(4, Math.round(fs * 0.45));
      const byy = Math.round(by + (fs + 2) / 2 - bh / 2);
      g.fillStyle = P.night; g.fillRect(bx, byy, bw, bh);
      g.fillStyle = run ? P.lime : P.sky; g.fillRect(bx, byy, Math.round(bw * progress), bh);
    }
    g.textBaseline = 'middle';
  }

  private outline(g: CanvasRenderingContext2D, w: Worker, f: number, x: number, y: number, h: number) {
    const sil = silhouetteAtlas(w);
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) g.drawImage(sil, f * CW, 0, CW, h, x + dx, y + dy, CW, h);
  }
}
