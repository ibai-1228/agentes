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
  office: [0, 1, 2, 3, 4, 5], lab: [0, 1, 3, 4, 5], server: [0, 1, 3, 4], library: [0, 1, 2, 3, 4], lounge: [0, 1, 2, 4],
};
export function deskSlots(kind: RoomKind): DeskSlot[] {
  return SLOTS_BY_KIND[kind].map((i) => {
    const [x, y, lane] = SLOT_POS[i];
    return { x, y, seatX: x + 19, seatY: y + 3, lane };
  });
}

/** LEDs animados (salas de servidores) — coordenadas locales. */
export const RACKS_X = [124, 144, 164];
/** LEDs animados (cueva: racks de ordenadores) — coordenadas locales. */
export function serverLeds(kind: RoomKind): [number, number][] {
  if (kind !== 'server') return [];
  const leds: [number, number][] = [];
  for (const rx of RACKS_X) for (let i = 0; i < 4; i++) leds.push([rx + 4 + (i % 2) * 8, 18 + i * 8]);
  return leds;
}

/** Puertas hacia las salas vecinas (el edificio es continuo). */
export interface Doors { n: boolean; s: boolean; e: boolean; w: boolean }
export const DOOR_X0 = 84, DOOR_X1 = 108; // hueco de las puertas norte/sur
export const DOOR_Y0 = 84, DOOR_Y1 = 110; // hueco de las puertas este/oeste

/** Nombre temático por defecto de cada tipo de sala. */
export const THEME_NAMES: Record<RoomKind, string> = {
  office: 'Cuartel general', lab: 'Isla de los dinosaurios', server: 'Cueva del murciélago',
  library: 'Escuela de magia', lounge: 'Garaje del tiempo',
};

const THEMES: Record<RoomKind, { floorA: string; floorB: string; frame: string; door: string }> = {
  office: { floorA: '#8a5a3c', floorB: '#7a4e34', frame: P.ink, door: '#6b3e2a' },
  lab: { floorA: '#5a8c3a', floorB: '#4f7d33', frame: '#12301c', door: '#6b4a2a' },
  server: { floorA: '#2f3550', floorB: '#272c43', frame: '#0b0c14', door: '#1f2437' },
  library: { floorA: '#5d3b2a', floorB: '#4e3123', frame: '#1c1418', door: '#3a2418' },
  lounge: { floorA: '#8b9bb4', floorB: '#7f8fa8', frame: '#2b2f45', door: '#566c86' },
};

/** Color identificativo de cada sección (leyenda, títulos y carteles). */
export const ROOM_COLORS: Record<RoomKind, string> = {
  office: P.orange, lab: P.lime, server: P.sky, library: P.red, lounge: P.cyan,
};

const roomCache = new Map<string, HTMLCanvasElement>();

/** Capa estática de la sala, pre-renderizada a 1× (192×144 px), con sus puertas. */
export function roomCanvas(room: Pick<Room, 'id' | 'kind'>, doors: Doors = { n: false, s: true, e: false, w: false }): HTMLCanvasElement {
  const key = `${room.kind}:${+doors.n}${+doors.s}${+doors.e}${+doors.w}`;
  const hit = roomCache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = ROOM_W; c.height = ROOM_H;
  const g = c.getContext('2d')!;
  const th = THEMES[room.kind];
  const r = (x: number, y: number, w: number, h: number, col: string) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  // Ruido determinista (mismo dibujo siempre).
  let seed = 7 + room.kind.length * 31;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  /* ---- suelo */
  for (let y = WALL_H; y < ROOM_H; y += 8) for (let x = 0; x < ROOM_W; x += 16) {
    const alt = ((x / 16) + (y / 8)) % 2;
    r(x, y, 16, 8, alt ? th.floorA : th.floorB);
  }
  switch (room.kind) {
    case 'office':
      for (let y = WALL_H; y < ROOM_H; y += 8) for (let x = 0; x < ROOM_W; x += 16) r(x + ((y / 8) % 2 ? 0 : 8), y, 1, 8, shade(th.floorB, 0.8));
      break;
    case 'lab': // hierba con caminos de tierra y una gran huella
      for (let i = 0; i < 40; i++) r(Math.floor(rnd() * 186), WALL_H + Math.floor(rnd() * 100), 3, 2, rnd() > 0.5 ? '#6fa548' : '#3f6b28');
      r(0, 100, ROOM_W, 9, '#8a6a3c'); r(0, 100, ROOM_W, 1, '#6b4a2a');
      r(90, 112, 12, 14, '#3f6b28'); r(86, 108, 4, 6, '#3f6b28'); r(95, 106, 3, 7, '#3f6b28'); r(102, 108, 4, 6, '#3f6b28');
      break;
    case 'server': // piedra con grietas
      for (let i = 0; i < 18; i++) { const x = Math.floor(rnd() * 180), y = WALL_H + Math.floor(rnd() * 96); r(x, y, 6, 1, '#1d2133'); r(x + 5, y + 1, 1, 3, '#1d2133'); }
      break;
    case 'library': // alfombra roja central con ribete dorado
      r(DOOR_X0, WALL_H, DOOR_X1 - DOOR_X0, ROOM_H - WALL_H, P.red);
      r(DOOR_X0, WALL_H, 2, ROOM_H - WALL_H, P.yellow); r(DOOR_X1 - 2, WALL_H, 2, ROOM_H - WALL_H, P.yellow);
      for (let y = WALL_H + 6; y < ROOM_H; y += 12) r(DOOR_X0 + 10, y, 4, 4, shade(P.red, 1.25));
      break;
    case 'lounge': // hormigón con líneas de aparcamiento y mancha de aceite
      r(112, 106, 2, 36, P.yellow); r(188, 106, 2, 36, P.yellow);
      r(140, 128, 22, 6, '#5d6b82'); r(146, 126, 10, 10, '#5d6b82');
      break;
  }

  /* ---- pared */
  const wallStone = (base: string, mortar: string, bw = 16, bh = 8) => {
    r(0, 0, ROOM_W, WALL_H, base);
    for (let y = 0; y < WALL_H; y += bh) {
      r(0, y, ROOM_W, 1, mortar);
      for (let x = (y / bh) % 2 ? 0 : bw / 2; x < ROOM_W; x += bw) r(x, y, 1, bh, mortar);
    }
  };
  const window_ = (x: number) => {
    r(x, 8, 30, 20, P.ink); r(x + 2, 10, 26, 16, P.sky); r(x + 2, 10, 26, 6, P.cyan);
    r(x + 14, 10, 2, 16, P.ink); r(x + 4, 12, 6, 2, P.white);
  };
  const plant = (x: number, y: number, leaf: string = P.green) => {
    r(x + 2, y + 10, 8, 7, P.orange); r(x + 2, y + 10, 8, 2, shade(P.orange, 0.7));
    r(x + 3, y + 2, 6, 8, leaf); r(x, y + 4, 4, 5, leaf); r(x + 8, y + 4, 4, 5, leaf); r(x + 4, y, 3, 4, P.lime);
  };
  const shelf = (x: number) => {
    r(x, 6, 22, 40, '#6b3e2a'); r(x + 2, 8, 18, 36, '#3a2418');
    const cols = [P.red, P.blue, P.yellow, P.green, P.plum, P.sky, P.orange];
    for (let s = 0; s < 4; s++) {
      r(x + 2, 16 + s * 9, 18, 2, '#6b3e2a');
      for (let b = 0; b < 6; b++) r(x + 3 + b * 3, 9 + s * 9, 2, 7 - ((b + s) % 3), cols[(b * 3 + s) % cols.length]);
    }
  };

  switch (room.kind) {
    case 'office': {
      r(0, 0, ROOM_W, WALL_H, '#94b0c2');
      for (let x = 0; x < ROOM_W; x += 24) r(x, 4, 1, WALL_H - 10, shade('#94b0c2', 0.92));
      r(0, WALL_H - 6, ROOM_W, 6, '#566c86');
      window_(14); window_(148); plant(62, 22);
      r(116, 12, 22, 14, P.white); r(118, 14, 18, 1, P.slate); r(118, 17, 12, 1, P.slate); r(118, 20, 15, 1, P.red); r(118, 23, 9, 1, P.green);
      break;
    }
    case 'lab': { // isla de dinosaurios: selva, valla eléctrica y un dino curioso
      r(0, 0, ROOM_W, WALL_H, '#2f6b3f');
      for (let i = 0; i < 26; i++) { const x = Math.floor(rnd() * 186), y = Math.floor(rnd() * 22); r(x, y, 8, 5, i % 3 ? '#38b764' : '#1e5a3a'); r(x + 2, y - 2, 4, 2, '#a7f070'); }
      // dino asomándose por encima de la valla
      r(22, 6, 22, 12, '#5a9e3a'); r(40, 10, 8, 8, '#5a9e3a'); r(24, 4, 10, 4, '#5a9e3a'); r(30, 8, 3, 3, P.white); r(31, 9, 2, 2, P.ink);
      r(40, 16, 8, 2, P.white); r(42, 16, 1, 3, P.ink); r(45, 16, 1, 3, P.ink); r(26, 18, 14, 6, '#4a8a30');
      // valla eléctrica con cartel de peligro
      for (const x of [6, 38, 70, 118, 150, 182]) r(x, 10, 3, 26, '#566c86');
      for (const y of [14, 22, 30]) { r(0, y, DOOR_X0, 1, P.silver); r(DOOR_X1, y, ROOM_W - DOOR_X1, 1, P.silver); }
      r(132, 14, 16, 12, P.yellow); r(132, 14, 16, 1, P.ink); r(139, 16, 2, 6, P.ink); r(139, 23, 2, 2, P.ink);
      for (let x = 0; x < ROOM_W; x += 12) { r(x, WALL_H - 6, 6, 6, P.yellow); r(x + 6, WALL_H - 6, 6, 6, P.ink); }
      break;
    }
    case 'server': { // cueva del murciélago: roca, estalactitas, murciélagos y superordenador
      r(0, 0, ROOM_W, WALL_H, '#23273b');
      for (let i = 0; i < 30; i++) r(Math.floor(rnd() * 186), Math.floor(rnd() * 34), 6 + Math.floor(rnd() * 8), 3, rnd() > 0.5 ? '#2e3350' : '#1a1d2c');
      for (const [x, h] of [[4, 10], [54, 7], [72, 12], [112, 8], [186, 9]] as const) for (let k = 0; k < h; k++) r(x + Math.floor(k / 3), k, 6 - Math.floor(k / 2), 1, '#3a4060');
      const bat = (x: number, y: number) => { r(x + 2, y, 3, 3, P.ink); r(x, y + 1, 2, 2, P.ink); r(x + 5, y + 1, 2, 2, P.ink); r(x + 2, y - 1, 1, 1, P.ink); r(x + 4, y - 1, 1, 1, P.ink); };
      bat(64, 6); bat(76, 14); bat(108, 4); bat(114, 22);
      // pantalla gigante del superordenador
      r(6, 8, 52, 26, P.ink); r(8, 10, 15, 14, '#102030'); r(25, 10, 15, 14, '#102030'); r(42, 10, 14, 14, '#102030');
      for (let i = 0; i < 4; i++) { r(10, 12 + i * 3, 9 - i, 1, P.lime); r(27, 12 + i * 3, 6 + i, 1, P.sky); }
      r(44, 13, 10, 8, '#1f5f8f'); r(47, 15, 4, 4, P.cyan); r(20, 26, 22, 6, '#333c57'); r(22, 28, 18, 2, P.slate);
      for (const x of RACKS_X) { r(x, 6, 20, 40, P.ink); r(x + 2, 8, 16, 36, P.night); for (let i = 0; i < 4; i++) { r(x + 3, 10 + i * 8, 14, 6, '#1f2437'); r(x + 3, 15 + i * 8, 14, 1, P.slate); } }
      r(0, WALL_H - 4, ROOM_W, 4, '#15172a');
      break;
    }
    case 'library': { // escuela de magia: piedra, estandartes, velas flotantes y caldero
      wallStone('#6b6f86', '#4b4f66');
      shelf(6); shelf(164);
      const banner = (x: number, col: string) => { r(x, 6, 12, 22, col); r(x + 4, 28, 4, 2, col); r(x, 6, 12, 2, P.yellow); r(x + 4, 13, 4, 4, P.yellow); };
      banner(36, P.red); banner(56, P.green); banner(124, P.blue); banner(144, '#c7a83a');
      for (const [x, y] of [[34, 2], [64, 4], [116, 3], [150, 2], [76, 1]] as const) { r(x, y + 2, 2, 5, P.white); r(x, y, 2, 2, P.yellow); r(x, y - 1, 1, 1, P.orange); }
      r(0, WALL_H - 4, ROOM_W, 4, '#4b4f66');
      break;
    }
    case 'lounge': { // garaje del viajero del tiempo: relojes, herramientas y persiana
      r(0, 0, ROOM_W, WALL_H, '#566c86');
      for (let x = 0; x < ROOM_W; x += 8) r(x, 0, 1, WALL_H, '#4b5a72');
      r(6, 8, 30, 26, '#8a5a3c'); for (let i = 0; i < 12; i++) r(9 + (i % 4) * 7, 11 + Math.floor(i / 4) * 7, 1, 1, '#5d3b2a');
      r(10, 12, 2, 12, P.silver); r(9, 12, 4, 2, P.slate); r(18, 14, 8, 2, P.red); r(30, 12, 2, 10, P.silver); r(28, 20, 6, 2, P.yellow);
      const clock = (x: number, y: number) => { r(x + 1, y, 8, 10, P.white); r(x, y + 1, 10, 8, P.white); r(x + 4, y + 2, 1, 4, P.ink); r(x + 4, y + 5, 3, 1, P.ink); r(x + 1, y, 8, 1, P.slate); };
      clock(42, 8); clock(58, 12); clock(70, 6);
      r(114, 6, 70, 32, '#94b0c2'); for (let y = 8; y < 38; y += 3) r(114, y, 70, 1, '#7a8ea4'); r(114, 6, 70, 2, P.slate);
      r(140, 30, 18, 4, P.ink); // asa de la persiana
      r(0, WALL_H - 4, ROOM_W, 4, P.yellow); for (let x = 0; x < ROOM_W; x += 10) r(x, WALL_H - 4, 5, 4, P.ink);
      break;
    }
  }

  /* ---- puerta norte (hueco en la pared hacia la sala de arriba) */
  if (doors.n) {
    r(DOOR_X0 - 2, 2, DOOR_X1 - DOOR_X0 + 4, WALL_H - 2, th.door);
    r(DOOR_X0, 4, DOOR_X1 - DOOR_X0, WALL_H - 4, '#0e0f18');
    r(DOOR_X0, WALL_H - 10, DOOR_X1 - DOOR_X0, 10, shade(th.floorA, 0.55));
  }
  r(0, WALL_H, ROOM_W, 3, 'rgba(0,0,0,0.22)');

  /* ---- decoración extra (paredes y rincones libres de pasillos y escritorios) */
  const frame = (x: number, y: number, w: number, h: number, inner: string, border = '#6b3e2a') => { r(x, y, w, h, border); r(x + 1, y + 1, w - 2, h - 2, inner); };
  const crate = (x: number, y: number, col = '#8a5a3c') => { r(x, y, 12, 10, col); r(x, y, 12, 1, shade(col, 1.25)); r(x, y + 4, 12, 1, shade(col, 0.7)); r(x + 5, y, 1, 10, shade(col, 0.7)); };
  const rug = (x: number, y: number, w: number, h: number, a: string, b: string) => { r(x, y, w, h, a); r(x + 2, y + 2, w - 4, h - 4, b); r(x + 4, y + 4, w - 8, h - 8, a); };
  const lamp = (x: number, y: number) => { r(x + 3, y + 4, 2, 14, P.slate); r(x, y, 8, 5, P.yellow); r(x + 1, y + 18, 6, 2, P.ink); };
  switch (room.kind) {
    case 'office': {
      frame(52, 8, 14, 10, P.sky); r(54, 12, 10, 4, P.green); r(57, 10, 3, 3, P.yellow); // cuadro paisaje
      r(70, 6, 10, 10, P.white); r(70, 6, 10, 1, P.slate); r(74, 8, 1, 4, P.ink); r(74, 11, 3, 1, P.ink); // reloj
      r(140, 30, 6, 4, P.yellow); r(132, 30, 6, 4, P.lime); r(124, 30, 6, 4, P.cyan); // notas
      r(4, 112, 10, 22, P.silver); r(5, 104, 8, 9, P.sky); r(5, 104, 8, 2, P.cyan); r(6, 122, 2, 2, P.blue); // fuente de agua
      r(160, 108, 24, 14, '#333c57'); r(162, 110, 20, 4, P.slate); r(164, 116, 16, 2, P.white); // impresora
      rug(68, 112, 56, 24, '#29366f', '#3b5dc9');
      lamp(176, 44);
      break;
    }
    case 'lab': {
      // volcán al fondo y palmeras
      r(150, 2, 30, 6, '#5d275d'); r(156, 0, 18, 3, '#5d275d'); r(162, 0, 6, 2, P.orange);
      const palm = (x: number) => { r(x + 4, 6, 3, 30, '#6b3e2a'); r(x, 4, 12, 3, '#38b764'); r(x - 3, 6, 6, 2, '#38b764'); r(x + 9, 6, 6, 2, '#38b764'); r(x + 4, 2, 4, 3, '#a7f070'); };
      palm(52); palm(114);
      // fósil, rocas, helechos, huesos y cajas de peligro
      r(4, 46, 30, 14, '#c9b27a'); r(6, 48, 26, 10, '#a8915c'); r(9, 52, 18, 2, P.white); r(12, 50, 2, 6, P.white); r(18, 50, 2, 6, P.white); r(24, 50, 2, 6, P.white); r(26, 51, 4, 3, P.white);
      for (const [x, y] of [[66, 132], [176, 104], [8, 104]] as const) { r(x, y, 10, 6, '#6b6f86'); r(x + 2, y - 2, 6, 3, '#8b8fa6'); }
      const fern = (x: number, y: number) => { r(x + 4, y, 2, 10, '#1e5a3a'); r(x, y + 2, 4, 2, '#38b764'); r(x + 6, y + 3, 4, 2, '#38b764'); r(x + 1, y + 6, 3, 2, '#38b764'); r(x + 6, y + 7, 3, 2, '#38b764'); };
      fern(68, 112); fern(114, 116); fern(160, 128);
      crate(140, 120, '#8a6a3c'); r(143, 123, 6, 4, P.yellow); r(145, 124, 2, 2, P.ink);
      r(108, 128, 14, 4, '#3f6b28'); r(110, 126, 10, 2, '#41a6f6'); // charca
      break;
    }
    case 'server': {
      // cascada en la pared, mesa de inventos, muñeco de entrenamiento y plataforma iluminada
      r(64, 2, 10, 36, '#1f5f8f'); r(66, 2, 2, 36, '#41a6f6'); r(70, 6, 1, 30, '#73eff7'); r(60, 36, 18, 4, '#73eff7');
      r(6, 108, 26, 12, '#3d4766'); r(6, 108, 26, 2, P.slate); r(9, 104, 4, 4, P.yellow); r(16, 103, 6, 5, P.red); r(24, 105, 5, 3, P.lime);
      r(166, 102, 4, 30, '#6b3e2a'); r(162, 104, 12, 12, '#b13e53'); r(164, 96, 8, 8, '#e0a37a'); r(160, 130, 16, 3, P.ink); // muñeco
      r(70, 118, 52, 18, '#1d2133'); r(72, 120, 48, 14, '#262b40'); r(70, 118, 52, 1, P.sky); r(70, 135, 52, 1, P.sky);
      for (let x = 74; x < 120; x += 8) r(x, 126, 4, 1, '#3b5dc9');
      crate(176, 120, '#3d4766'); crate(176, 110, '#333c57');
      break;
    }
    case 'library': {
      // vidriera, retratos, búho, globo terráqueo, escoba y libros apilados
      r(70, 8, 12, 22, P.ink); r(71, 9, 5, 10, P.red); r(76, 9, 5, 10, P.blue); r(71, 19, 5, 10, P.yellow); r(76, 19, 5, 10, P.green); r(71, 8, 10, 1, P.ink);
      frame(110, 8, 10, 12, '#94b0c2', '#c7a83a'); r(113, 11, 4, 4, '#e0a37a'); r(112, 15, 6, 4, P.plum);
      r(170, 46, 8, 8, '#8a6a3c'); r(171, 47, 2, 2, P.yellow); r(175, 47, 2, 2, P.yellow); r(172, 50, 4, 3, '#c9b27a'); r(164, 54, 20, 2, '#6b3e2a'); // búho en percha
      r(8, 108, 14, 14, '#3b5dc9'); r(10, 110, 6, 4, P.green); r(14, 116, 6, 3, P.green); r(14, 122, 2, 8, '#c7a83a'); r(10, 130, 10, 2, '#c7a83a'); // globo
      r(176, 100, 2, 34, '#8a5a3c'); r(173, 128, 8, 8, '#c9b27a'); // escoba
      for (let i = 0; i < 4; i++) r(66, 126 - i * 3, 14 - i * 2, 3, [P.red, P.green, P.blue, P.yellow][i]); // libros
      break;
    }
    case 'lounge': {
      // neón, neumáticos, bidones, caja de herramientas y banco de trabajo
      r(84 - 2, 8, 2, 2, P.ink);
      r(4, 104, 14, 6, P.ink); r(4, 110, 14, 6, P.ink); r(4, 116, 14, 6, P.ink); r(8, 106, 6, 2, P.slate); r(8, 112, 6, 2, P.slate); r(8, 118, 6, 2, P.slate); // ruedas apiladas
      r(22, 112, 10, 16, P.red); r(22, 114, 10, 1, shade(P.red, 0.7)); r(22, 122, 10, 1, shade(P.red, 0.7)); // bidón
      r(68, 126, 20, 10, P.red); r(68, 126, 20, 2, shade(P.red, 1.2)); r(74, 124, 8, 2, P.ink); // caja de herramientas
      r(150, 72, 32, 8, '#6b3e2a'); r(152, 80, 2, 10, '#4e3123'); r(178, 80, 2, 10, '#4e3123'); r(154, 68, 6, 4, P.silver); r(164, 66, 8, 6, P.orange); r(174, 69, 4, 3, P.yellow); // banco
      break;
    }
  }

  /* ---- decoración del suelo y escritorios */
  if (room.kind === 'lab') { // incubadora de huevos
    r(108, 78, 26, 16, P.white); r(108, 78, 26, 3, P.silver); r(110, 72, 22, 4, P.orange); r(112, 76, 18, 2, '#ffcd75');
    for (const x of [111, 119, 127]) { r(x, 82, 6, 8, '#f4e4c4'); r(x + 2, 84, 1, 1, P.orange); r(x + 4, 87, 1, 1, P.green); }
    plant(176, 124, '#1e5a3a'); plant(4, 124, '#1e5a3a');
  }
  if (room.kind === 'library') { // caldero con pócima
    r(144, 118, 20, 14, P.ink); r(142, 116, 24, 4, '#333c57'); r(146, 117, 16, 3, P.lime); r(150, 114, 3, 3, P.lime); r(156, 112, 2, 2, P.lime);
    r(144, 132, 4, 3, P.ink); r(160, 132, 4, 3, P.ink);
  }
  if (room.kind === 'lounge') { // máquina del tiempo (deportivo plateado con luces azules)
    r(120, 118, 64, 14, '#c0cbdc'); r(128, 110, 40, 10, '#c0cbdc'); r(132, 112, 32, 6, '#29366f'); r(147, 112, 2, 6, '#c0cbdc');
    r(120, 128, 64, 4, '#8b9bb4'); r(120, 124, 64, 1, P.cyan); r(118, 120, 4, 4, P.yellow); r(182, 120, 4, 4, P.red);
    for (const x of [126, 166]) { r(x, 128, 12, 8, P.ink); r(x + 3, 130, 6, 4, P.slate); }
    r(150, 102, 6, 6, P.yellow); r(152, 98, 3, 4, P.yellow); r(149, 106, 3, 3, P.yellow); // rayo
  }
  for (const s of deskSlots(room.kind)) {
    const top = room.kind === 'server' ? '#3d4766' : room.kind === 'library' ? '#6b3e2a' : room.kind === 'lounge' ? '#94b0c2' : '#c7894e';
    const front = room.kind === 'server' ? '#262b40' : room.kind === 'library' ? '#4a2a1c' : room.kind === 'lounge' ? '#566c86' : '#8a5a3c';
    r(s.x + 1, s.y + 14, 26, 2, 'rgba(0,0,0,0.25)');
    r(s.x, s.y, 28, 5, top); r(s.x, s.y + 5, 28, 9, front); r(s.x, s.y + 5, 28, 1, shade(front, 0.75));
    r(s.x + 2, s.y + 14, 2, 2, shade(front, 0.75)); r(s.x + 24, s.y + 14, 2, 2, shade(front, 0.75));
    if (room.kind === 'library') { // bola de cristal en lugar de ordenador
      r(s.x + 4, s.y - 7, 8, 7, '#73eff7'); r(s.x + 5, s.y - 6, 3, 2, P.white); r(s.x + 3, s.y - 1, 10, 2, P.plum);
    } else {
      r(s.x + 2, s.y - 8, 11, 9, P.ink); r(s.x + 3, s.y - 7, 9, 6, '#24304a'); r(s.x + 6, s.y + 1, 3, 2, P.ink);
    }
    r(s.x + 15, s.y + 1, 8, 2, P.silver);
  }
  if (room.kind === 'office') plant(176, 124);
  if (room.kind === 'server') plant(176, 124, '#257179');

  /* ---- marco con huecos de puerta */
  r(0, 0, ROOM_W, 2, th.frame);
  r(0, ROOM_H - 3, ROOM_W, 3, th.frame);
  r(0, 0, 3, ROOM_H, th.frame);
  r(ROOM_W - 3, 0, 3, ROOM_H, th.frame);
  if (doors.s) r(DOOR_X0, ROOM_H - 3, DOOR_X1 - DOOR_X0, 3, th.floorB);
  if (doors.w) { r(0, DOOR_Y0, 3, DOOR_Y1 - DOOR_Y0, th.floorB); r(0, DOOR_Y0 - 2, 3, 2, th.door); r(0, DOOR_Y1, 3, 2, th.door); }
  if (doors.e) { r(ROOM_W - 3, DOOR_Y0, 3, DOOR_Y1 - DOOR_Y0, th.floorB); r(ROOM_W - 3, DOOR_Y0 - 2, 3, 2, th.door); r(ROOM_W - 3, DOOR_Y1, 3, 2, th.door); }
  if (!doors.s) r(DOOR_X0, ROOM_H - 3, DOOR_X1 - DOOR_X0, 3, th.frame);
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
