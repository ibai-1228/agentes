import type { Room, RoomKind, Worker } from '../data/types';
import { HAIR, P, PANTS, SHIRT, SKIN, shade } from './palette';

export const CW = 12; // ancho del personaje (px del mundo)
export const CH = 18; // alto del personaje
export const TILE = 16;
export const ROOM_W = 12 * TILE; // 192
export const ROOM_H = 9 * TILE; // 144
export const WALL_H = 40;

/* ------------------------------------------------------------ personajes */

const HEAD_FRONT = [
  '...OOOOOO...', '..OHHHHHHO..', '.OHHHHHHHHO.', '.OHHHHHHHHO.',
  '.OHSSSSSSHO.', '.OSSESSESSO.', '.OSSSSSSSSO.', '..OSSSSSSO..',
];
const HEAD_BACK = [
  '...OOOOOO...', '..OHHHHHHO..', '.OHHHHHHHHO.', '.OHHHHHHHHO.',
  '.OHHHHHHHHO.', '.OHHHHHHHHO.', '.OHHHHHHHHO.', '..OHHHHHHO..',
];
const HEAD_SIDE = [
  '...OOOOOO...', '..OHHHHHHO..', '.OHHHHHHHHO.', '.OHHHHHHHHO.',
  '.OHHHSSSSSO.', '.OHHSSSSESO.', '.OHHSSSSSSO.', '..OHSSSSSO..',
];
const BODY_FRONT = ['...OCCCCO...', '..OCCCCCCO..', '.OSCCCCCCSO.', '.OSCDCCDCSO.', '..ODDDDDDO..'];
const BODY_TYPE_A = ['...OCCCCO...', '..OCCCCCCO..', '.OCCCCCCCCO.', '.OSSDCCDSSO.', '..ODDDDDDO..'];
const BODY_TYPE_B = ['...OCCCCO...', '..OCCCCCCO..', '.OCCCCCCCCO.', '.OCSSCCSSCO.', '..ODDDDDDO..'];
const BODY_SIDE = ['....OCCO....', '...OCCCCO...', '...OCSCCO...', '...OCSDCO...', '...ODDDDO...'];
const LEGS_FRONT = [
  ['..OPPPPPPO..', '..OPPOOPPO..', '..OPPOOPPO..', '..OBBOOBBO..', '...OO..OO...'],
  ['..OPPPPPPO..', '..OPPOOPPO..', '..OBBOOPPO..', '...OO.OBBO..', '.......OO...'],
  ['..OPPPPPPO..', '..OPPOOPPO..', '..OPPOOPPO..', '..OBBOOBBO..', '...OO..OO...'],
  ['..OPPPPPPO..', '..OPPOOPPO..', '..OPPOOBBO..', '..OBBO.OO...', '...OO.......'],
];
const LEGS_SIDE = [
  ['...OPPPPO...', '...OPPPPO...', '...OPPPPO...', '...OBBBBBO..', '....OOOOO...'],
  ['...OPPPPO...', '..OPPOOPPO..', '.OPPO..OPPO.', '.OBBO..OBBBO', '..OO....OOO.'],
  ['...OPPPPO...', '...OPPPPO...', '...OPPPPO...', '...OBBBBBO..', '....OOOOO...'],
  ['...OPPPPO...', '...OPPPPO...', '..OPPOPPO...', '..OBBOBBBO..', '...OO.OOO...'],
];

export type Dir = 'down' | 'up' | 'right' | 'left';
/** Índices de fotograma dentro del atlas de cada personaje. */
export const FRAME = { down: 0, up: 4, right: 8, left: 12, typeA: 16, typeB: 17 } as const;
const FRAMES = 18;

function frameRows(i: number): string[] {
  if (i < 4) return [...HEAD_FRONT, ...BODY_FRONT, ...LEGS_FRONT[i]];
  if (i < 8) return [...HEAD_BACK, ...BODY_FRONT.map((r) => r.replace(/S/g, 'C')), ...LEGS_FRONT[i - 4]];
  if (i < 16) return [...HEAD_SIDE, ...BODY_SIDE, ...LEGS_SIDE[i % 4]];
  return [...HEAD_FRONT, ...(i === 16 ? BODY_TYPE_A : BODY_TYPE_B), ...LEGS_FRONT[0]];
}

const atlasCache = new Map<string, HTMLCanvasElement>();

export function lookKey(w: Pick<Worker, 'look'>) {
  const l = w.look;
  return `${l.hair}.${l.skin}.${l.shirt}.${l.pants}`;
}

/** Atlas 216×18 px con los 18 fotogramas de un personaje (se genera una vez). */
export function characterAtlas(w: Pick<Worker, 'look'>): HTMLCanvasElement {
  const key = lookKey(w);
  const hit = atlasCache.get(key);
  if (hit) return hit;
  const shirt = SHIRT[w.look.shirt % SHIRT.length];
  const colors: Record<string, string> = {
    O: P.ink, H: HAIR[w.look.hair % HAIR.length], S: SKIN[w.look.skin % SKIN.length], E: P.ink,
    C: shirt, D: shade(shirt, 0.72), P: PANTS[w.look.pants % PANTS.length], B: '#2a1d1a',
  };
  const c = document.createElement('canvas');
  c.width = CW * FRAMES; c.height = CH;
  const g = c.getContext('2d')!;
  for (let f = 0; f < FRAMES; f++) {
    const rows = frameRows(f);
    const mirror = f >= 12 && f < 16;
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
      const ch = rows[y][mirror ? CW - 1 - x : x];
      if (ch === '.') continue;
      g.fillStyle = colors[ch];
      g.fillRect(f * CW + x, y, 1, 1);
    }
  }
  atlasCache.set(key, c);
  return c;
}

const avatarCache = new Map<string, string>();
/** Retrato (data URL) para la interfaz — cacheado por apariencia. */
export function avatarURL(w: Pick<Worker, 'look'>, scale = 4): string {
  const key = `${lookKey(w)}@${scale}`;
  const hit = avatarCache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = CW * scale; c.height = 13 * scale;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  g.drawImage(characterAtlas(w), 0, 0, CW, 13, 0, 0, CW * scale, 13 * scale);
  const url = c.toDataURL();
  avatarCache.set(key, url);
  return url;
}

/* -------------------------------------------------------------- habitaciones */

export interface DeskSlot { x: number; y: number; seatX: number; seatY: number; lane: number }

// Puestos de trabajo (coordenadas locales de la habitación).
const ROW1_Y = 80, ROW2_Y = 116;
export const LANES = [62, 104, 140];
export const PASSAGE_X = 96;
const SLOT_POS: [number, number, number][] = [
  [14, ROW1_Y, 0], [58, ROW1_Y, 0], [106, ROW1_Y, 0], [150, ROW1_Y, 0], [36, ROW2_Y, 1], [128, ROW2_Y, 1],
];
const SLOTS_BY_KIND: Record<RoomKind, number[]> = {
  office: [0, 1, 2, 3, 4, 5], lab: [0, 1, 3, 4, 5], server: [0, 3, 4, 5], library: [0, 1, 2, 3, 4], lounge: [1, 2],
};
export function deskSlots(kind: RoomKind): DeskSlot[] {
  return SLOTS_BY_KIND[kind].map((i) => {
    const [x, y, lane] = SLOT_POS[i];
    return { x, y, seatX: x + 19, seatY: y + 3, lane };
  });
}

/** LEDs animados (salas de servidores) — coordenadas locales. */
export function serverLeds(kind: RoomKind): [number, number][] {
  if (kind !== 'server') return [];
  const leds: [number, number][] = [];
  for (const rx of [8, 32, 120, 144, 168]) for (let i = 0; i < 4; i++) leds.push([rx + 4 + (i % 2) * 8, 18 + i * 8]);
  return leds;
}

const THEMES: Record<RoomKind, { wall: string; trim: string; floorA: string; floorB: string; pattern: 'planks' | 'tiles' | 'grid' | 'carpet' }> = {
  office: { wall: '#94b0c2', trim: '#566c86', floorA: '#8a5a3c', floorB: '#7a4e34', pattern: 'planks' },
  lab: { wall: '#73eff7', trim: '#257179', floorA: '#e8eef2', floorB: '#cdd8e0', pattern: 'tiles' },
  server: { wall: '#29366f', trim: '#1a1c2c', floorA: '#333c57', floorB: '#2b3249', pattern: 'grid' },
  library: { wall: '#5d275d', trim: '#3a1838', floorA: '#b13e53', floorB: '#9c3549', pattern: 'carpet' },
  lounge: { wall: '#ffcd75', trim: '#ef7d57', floorA: '#38b764', floorB: '#2fa058', pattern: 'carpet' },
};

/** Color identificativo de cada sección (leyenda, títulos y carteles). */
export const ROOM_COLORS: Record<RoomKind, string> = {
  office: P.orange, lab: P.cyan, server: P.sky, library: P.red, lounge: P.green,
};

const roomCache = new Map<string, HTMLCanvasElement>();

/** Capa estática de la habitación, pre-renderizada a 1× (192×144 px). */
export function roomCanvas(room: Pick<Room, 'id' | 'kind'>): HTMLCanvasElement {
  const key = `${room.id}:${room.kind}`;
  const hit = roomCache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = ROOM_W; c.height = ROOM_H;
  const g = c.getContext('2d')!;
  const th = THEMES[room.kind];
  const r = (x: number, y: number, w: number, h: number, col: string) => { g.fillStyle = col; g.fillRect(x, y, w, h); };

  // Suelo
  for (let y = WALL_H; y < ROOM_H; y += 8) for (let x = 0; x < ROOM_W; x += 16) {
    const alt = th.pattern === 'planks' ? ((y / 8) % 2 ? (x / 16) % 2 : ((x / 16) + 1) % 2) : ((x / 16 + y / 8) % 2);
    r(x, y, 16, 8, alt ? th.floorA : th.floorB);
    if (th.pattern === 'planks') r(x + ((y / 8) % 2 ? 0 : 8), y, 1, 8, shade(th.floorB, 0.8));
    if (th.pattern === 'grid') { r(x, y, 16, 1, '#3d4766'); r(x, y, 1, 8, '#3d4766'); }
    if (th.pattern === 'tiles') r(x, y, 1, 8, '#b8c6d0');
  }
  if (th.pattern === 'carpet') { // alfombra con borde
    r(8, WALL_H + 6, ROOM_W - 16, 1, shade(th.floorA, 1.25));
    r(8, ROOM_H - 10, ROOM_W - 16, 1, shade(th.floorA, 1.25));
  }
  // Pared + zócalo + sombra
  r(0, 0, ROOM_W, WALL_H, th.wall);
  for (let x = 0; x < ROOM_W; x += 24) r(x, 4, 1, WALL_H - 10, shade(th.wall, 0.92));
  r(0, WALL_H - 6, ROOM_W, 6, th.trim);
  r(0, WALL_H, ROOM_W, 3, 'rgba(0,0,0,0.22)');
  // Marco de la habitación
  r(0, 0, ROOM_W, 2, P.ink); r(0, ROOM_H - 3, ROOM_W, 3, P.ink); r(0, 0, 3, ROOM_H, P.ink); r(ROOM_W - 3, 0, 3, ROOM_H, P.ink);
  // Puerta inferior
  r(84, ROOM_H - 3, 24, 3, shade(th.floorA, 0.7));

  const window_ = (x: number) => {
    r(x, 8, 30, 20, P.ink); r(x + 2, 10, 26, 16, P.sky); r(x + 2, 10, 26, 6, P.cyan);
    r(x + 14, 10, 2, 16, P.ink); r(x + 4, 12, 6, 2, P.white);
  };
  const plant = (x: number, y: number) => {
    r(x + 2, y + 10, 8, 7, P.orange); r(x + 2, y + 10, 8, 2, shade(P.orange, 0.7));
    r(x + 3, y + 2, 6, 8, P.green); r(x, y + 4, 4, 5, P.green); r(x + 8, y + 4, 4, 5, P.green); r(x + 4, y, 3, 4, P.lime);
  };
  const shelf = (x: number, books: boolean) => {
    r(x, 6, 22, 40, '#6b3e2a'); r(x + 2, 8, 18, 36, '#4a2a1c');
    const cols = [P.red, P.blue, P.yellow, P.green, P.plum, P.sky, P.orange];
    for (let s = 0; s < 4; s++) {
      r(x + 2, 16 + s * 9, 18, 2, '#6b3e2a');
      if (books) for (let b = 0; b < 6; b++) r(x + 3 + b * 3, 9 + s * 9, 2, 7 - ((b + s) % 3), cols[(b * 3 + s) % cols.length]);
    }
  };
  const rack = (x: number) => {
    r(x, 6, 20, 40, P.ink); r(x + 2, 8, 16, 36, P.night);
    for (let i = 0; i < 4; i++) { r(x + 3, 10 + i * 8, 14, 6, '#1f2437'); r(x + 3, 15 + i * 8, 14, 1, P.slate); }
  };

  switch (room.kind) {
    case 'office': window_(20); window_(140); plant(80, 22); r(104, 14, 18, 12, P.white); r(106, 16, 14, 1, P.slate); r(106, 19, 10, 1, P.slate); r(106, 22, 12, 1, P.red); break;
    case 'lab': window_(80);
      for (const x of [10, 140]) { r(x, 24, 40, 16, P.white); r(x, 24, 40, 3, P.silver);
        r(x + 4, 16, 4, 8, P.lime); r(x + 12, 14, 4, 10, P.sky); r(x + 22, 18, 6, 6, P.red); r(x + 32, 15, 4, 9, P.yellow); }
      break;
    case 'server': for (const x of [8, 32, 120, 144, 168]) rack(x); r(60, 14, 50, 18, P.ink); r(62, 16, 46, 14, '#102030');
      for (let i = 0; i < 5; i++) r(64, 18 + i * 2, 10 + ((i * 7) % 30), 1, P.lime); break;
    case 'library': for (const x of [6, 30, 140, 164]) shelf(x, true); window_(80); break;
    case 'lounge': window_(14); window_(148);
      // Sofá
      r(54, 22, 60, 22, P.red); r(54, 22, 60, 6, shade(P.red, 1.2)); r(52, 28, 6, 16, shade(P.red, 0.75)); r(110, 28, 6, 16, shade(P.red, 0.75));
      r(60, 30, 48, 2, shade(P.red, 0.8));
      // Cafetera
      r(126, 22, 16, 22, P.slate); r(128, 24, 12, 6, P.ink); r(131, 34, 6, 6, P.white); r(130, 26, 3, 2, P.lime);
      plant(4, 120); plant(176, 120);
      // Mesa baja
      r(70, 128, 52, 8, '#6b3e2a'); r(70, 128, 52, 2, '#8a5a3c'); r(80, 124, 6, 4, P.white); r(100, 125, 10, 3, P.yellow);
      break;
  }
  // Escritorios
  for (const s of deskSlots(room.kind)) {
    r(s.x + 1, s.y + 14, 26, 2, 'rgba(0,0,0,0.25)');
    r(s.x, s.y, 28, 5, '#c7894e'); r(s.x, s.y + 5, 28, 9, '#8a5a3c'); r(s.x, s.y + 5, 28, 1, '#6b3e2a');
    r(s.x + 2, s.y + 14, 2, 2, '#6b3e2a'); r(s.x + 24, s.y + 14, 2, 2, '#6b3e2a');
    r(s.x + 2, s.y - 8, 11, 9, P.ink); r(s.x + 3, s.y - 7, 9, 6, '#24304a'); r(s.x + 6, s.y + 1, 3, 2, P.ink);
    r(s.x + 15, s.y + 1, 8, 2, P.silver);
  }
  if (room.kind !== 'lounge' && room.kind !== 'library') plant(176, 124);
  roomCache.set(key, c);
  return c;
}

export function clearSpriteCaches() { roomCache.clear(); atlasCache.clear(); avatarCache.clear(); }

const silCache = new Map<string, HTMLCanvasElement>();
/** Silueta amarilla del atlas, para dibujar el contorno de selección. */
export function silhouetteAtlas(w: Pick<Worker, 'look'>): HTMLCanvasElement {
  const key = lookKey(w);
  const hit = silCache.get(key);
  if (hit) return hit;
  const src = characterAtlas(w);
  const c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  const g = c.getContext('2d')!;
  g.drawImage(src, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = P.yellow;
  g.fillRect(0, 0, c.width, c.height);
  silCache.set(key, c);
  return c;
}
