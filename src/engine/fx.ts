// Animaciones de ambiente (capa dinámica, se dibuja cada fotograma sobre la sala
// pre-renderizada) y exterior del edificio: jardín, árboles, farolas y día/noche.
import type { RoomKind } from '../data/types';
import { P } from './palette';

type G = CanvasRenderingContext2D;

/** 0 = pleno día … 1 = noche cerrada, según la hora local. */
export function nightLevel(d = new Date()) {
  const h = d.getHours() + d.getMinutes() / 60;
  if (h >= 8 && h < 19) return 0;
  if (h >= 19 && h < 21) return (h - 19) / 2;
  if (h >= 6 && h < 8) return 1 - (h - 6) / 2;
  return 1;
}

const mix = (a: string, b: string, t: number) => {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const c = (s: number) => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t);
  return `rgb(${c(16)},${c(8)},${c(0)})`;
};

/** Cielo en una ventana (nubes de día, estrellas de noche). */
function sky(g: G, x: number, y: number, w: number, h: number, t: number, night: number) {
  g.fillStyle = mix('#41a6f6', '#1a1c2c', night); g.fillRect(x, y, w, h);
  g.fillStyle = mix('#73eff7', '#29366f', night); g.fillRect(x, y, w, Math.round(h * 0.35));
  if (night > 0.5) {
    g.fillStyle = P.white;
    for (let i = 0; i < 4; i++) if ((Math.floor(t * 1.5) + i) % 5) g.fillRect(x + ((i * 7 + 3) % (w - 1)), y + ((i * 5 + 2) % (h - 2)), 1, 1);
    g.fillStyle = P.yellow; g.fillRect(x + w - 6, y + 2, 3, 3);
  } else {
    g.fillStyle = 'rgba(244,244,244,0.9)';
    for (let i = 0; i < 2; i++) {
      const cx = x + ((t * (3 + i * 2) + i * 13) % (w + 10)) - 8;
      const x0 = Math.max(x, cx), x1 = Math.min(x + w, cx + 8);
      if (x1 > x0) g.fillRect(x0, y + 3 + i * 6, x1 - x0, 2);
    }
  }
}

/** Efectos animados de cada sala (coordenadas del mundo; o = esquina de la sala). */
export function roomFx(g: G, kind: RoomKind, ox: number, oy: number, t: number, night: number) {
  const r = (x: number, y: number, w: number, h: number, c: string) => { g.fillStyle = c; g.fillRect(ox + x, oy + y, w, h); };
  switch (kind) {
    case 'office': {
      for (const wx of [14, 148]) { sky(g, ox + wx + 2, oy + 10, 12, 16, t, night); sky(g, ox + wx + 16, oy + 10, 12, 16, t + 3, night); }
      // reloj de pared: segundero
      const a = (t % 60) / 60 * Math.PI * 2;
      r(74 + Math.round(Math.sin(a) * 3), 11 - Math.round(Math.cos(a) * 3), 1, 1, P.red);
      break;
    }
    case 'lab': {
      // el dinosaurio parpadea y abre la boca de vez en cuando
      if (t % 4 < 0.18) r(30, 8, 3, 3, '#5a9e3a');
      if (t % 9 < 1.2) { r(40, 18, 8, 3, '#1a1c2c'); r(41, 18, 1, 1, P.white); r(46, 18, 1, 1, P.white); }
      // humo del volcán
      for (let i = 0; i < 3; i++) {
        const p = ((t * 0.5 + i / 3) % 1);
        g.fillStyle = `rgba(148,176,194,${0.8 - p * 0.8})`;
        g.fillRect(ox + 161 + Math.round(Math.sin(t + i) * 2), oy - Math.round(p * 6), 4 + Math.round(p * 4), 3);
      }
      // pterosaurio cruzando el cielo cada 14 s
      const pt = t % 14;
      if (pt < 5) {
        const px = -20 + pt * 46, py = 3 + Math.round(Math.sin(t * 3) * 2), flap = Math.floor(t * 6) % 2;
        r(px, py + 2, 10, 2, '#5d275d'); r(px + 9, py + 1, 4, 2, '#5d275d'); r(px + 12, py + 2, 2, 1, P.orange);
        if (flap) { r(px + 2, py - 2, 4, 4, '#7a3a7a'); } else { r(px + 2, py + 4, 4, 3, '#7a3a7a'); }
      }
      // chispas en la valla eléctrica
      if (Math.floor(t * 5) % 7 === 0) { const sx = [12, 46, 128, 160][Math.floor(t) % 4]; r(sx, 13, 2, 2, P.yellow); r(sx + 1, 12, 1, 1, P.white); }
      // huevos que se mueven
      if (t % 6 < 0.6) r(119, 81, 6, 1, '#f4e4c4');
      break;
    }
    case 'server': {
      // murciélagos volando
      for (let i = 0; i < 3; i++) {
        const bx = ((t * (14 + i * 6) + i * 70) % 230) - 20, by = 8 + i * 9 + Math.round(Math.sin(t * 4 + i) * 2);
        const up = Math.floor(t * 8 + i) % 2;
        r(bx + 2, by, 3, 2, P.ink); r(bx, by + (up ? -1 : 1), 2, 1, P.ink); r(bx + 5, by + (up ? -1 : 1), 2, 1, P.ink);
      }
      // cascada que corre
      for (let k = 0; k < 6; k++) r(66 + (k % 3) * 2, ((t * 30 + k * 7) % 34) + 2, 1, 3, P.cyan);
      // línea de escaneo en la pantalla gigante
      r(8, 10 + Math.floor((t * 10) % 14), 48, 1, 'rgba(167,240,112,0.5)');
      // gotas de las estalactitas
      const dp = (t * 0.7) % 1; r(75, 12 + Math.round(dp * 26), 1, 2, P.sky);
      // plataforma que brilla
      g.fillStyle = `rgba(65,166,246,${0.15 + 0.15 * Math.sin(t * 2)})`; g.fillRect(ox + 72, oy + 120, 48, 14);
      break;
    }
    case 'library': {
      // velas parpadeantes
      for (const [x, y] of [[34, 2], [64, 4], [116, 3], [150, 2], [76, 1]] as const) {
        const f = Math.floor(t * 8 + x) % 3;
        r(x, y - (f === 0 ? 2 : 1), 2, f === 0 ? 3 : 2, f === 2 ? P.orange : P.yellow);
        g.fillStyle = `rgba(255,205,117,${0.12 + 0.05 * f})`; g.fillRect(ox + x - 3, oy + y - 3, 8, 10);
      }
      // burbujas del caldero
      for (let i = 0; i < 4; i++) {
        const p = (t * 0.6 + i / 4) % 1;
        r(148 + ((i * 5) % 12), 114 - Math.round(p * 14), 2, 2, p < 0.7 ? P.lime : '#38b764');
      }
      // destellos mágicos que suben
      for (let i = 0; i < 6; i++) {
        const p = (t * 0.25 + i / 6) % 1;
        if (Math.floor(t * 4 + i) % 3 === 0) continue;
        r(20 + i * 28 + Math.round(Math.sin(t + i) * 4), 136 - Math.round(p * 90), 1, 1, i % 2 ? P.cyan : P.yellow);
      }
      // libro flotando
      const by = 92 + Math.round(Math.sin(t * 1.5) * 3);
      r(140, by, 10, 6, P.plum); r(141, by + 1, 8, 4, P.white); r(145, by, 1, 6, P.ink);
      break;
    }
    case 'lounge': {
      // agujas de los relojes
      for (const [cx, cy, sp] of [[46, 13, 1], [62, 17, 0.6], [74, 11, 1.6]] as const) {
        const a = t * sp;
        r(cx + Math.round(Math.sin(a) * 3), cy - Math.round(Math.cos(a) * 3), 1, 1, P.red);
      }
      // brillo azul del coche que late y chispas eléctricas
      g.fillStyle = `rgba(115,239,247,${0.35 + 0.35 * Math.sin(t * 3)})`; g.fillRect(ox + 120, oy + 123, 64, 3);
      if (t % 3 < 0.25) {
        r(126 + Math.floor(t * 40) % 50, 108, 2, 6, P.cyan); r(128 + Math.floor(t * 40) % 50, 114, 2, 4, P.white);
        g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(ox + 112, oy + 96, 80, 44);
      }
      // humo del tubo de escape
      for (let i = 0; i < 2; i++) { const p = (t * 0.8 + i / 2) % 1; g.fillStyle = `rgba(148,176,194,${0.6 - p * 0.6})`; g.fillRect(ox + 112 - p * 10, oy + 128 - p * 4, 4, 3); }
      break;
    }
  }
}

/* ------------------------------------------------------------- exterior */

let grassTile: HTMLCanvasElement | null = null;
function grass(): HTMLCanvasElement {
  if (grassTile) return grassTile;
  const c = document.createElement('canvas');
  c.width = 32; c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = '#38b764'; g.fillRect(0, 0, 32, 32);
  const dots: [number, number, string][] = [
    [3, 5, '#2fa058'], [17, 2, '#2fa058'], [25, 12, '#2fa058'], [9, 20, '#2fa058'], [28, 27, '#2fa058'], [14, 29, '#2fa058'],
    [6, 13, '#a7f070'], [21, 22, '#a7f070'], [29, 4, '#a7f070'],
    [11, 9, P.yellow], [24, 18, P.white], [4, 27, P.red], [19, 8, '#f4b4d4'],
  ];
  for (const [x, y, col] of dots) { g.fillStyle = col; g.fillRect(x, y, col.startsWith('#2f') ? 2 : 1, col.startsWith('#2f') ? 1 : 1); }
  grassTile = c;
  return c;
}

function tree(g: G, x: number, y: number, v: number) {
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + 3, y + 26, 18, 4);
  g.fillStyle = '#6b3e2a'; g.fillRect(x + 10, y + 16, 4, 12);
  const leaf = v % 3 === 0 ? '#257179' : v % 3 === 1 ? '#2fa058' : '#38b764';
  g.fillStyle = P.ink; g.fillRect(x + 2, y + 3, 20, 15); g.fillRect(x + 5, y, 14, 21);
  g.fillStyle = leaf; g.fillRect(x + 3, y + 4, 18, 13); g.fillRect(x + 6, y + 1, 12, 19);
  g.fillStyle = '#a7f070'; g.fillRect(x + 7, y + 3, 4, 3); g.fillRect(x + 5, y + 7, 2, 2);
  if (v % 4 === 0) { g.fillStyle = P.red; g.fillRect(x + 14, y + 8, 2, 2); g.fillRect(x + 9, y + 12, 2, 2); }
}

function lampPost(g: G, x: number, y: number, night: number) {
  g.fillStyle = P.night; g.fillRect(x + 2, y + 4, 2, 18); g.fillRect(x, y + 21, 6, 2);
  g.fillStyle = night > 0.3 ? P.yellow : P.silver; g.fillRect(x, y, 6, 4);
  if (night > 0.3) { g.fillStyle = `rgba(255,205,117,${0.18 * night})`; g.fillRect(x - 10, y - 6, 26, 32); g.fillRect(x - 6, y - 2, 18, 24); }
}

/** Jardín alrededor del edificio (relleno de todo lo visible) con caminos, árboles y farolas. */
export function drawExterior(
  g: G, view: { x0: number; y0: number; x1: number; y1: number }, b: { x: number; y: number; w: number; h: number }, night: number,
) {
  const pat = g.createPattern(grass(), 'repeat');
  if (pat) { g.fillStyle = pat; g.fillRect(Math.floor(view.x0 / 32) * 32, Math.floor(view.y0 / 32) * 32, view.x1 - view.x0 + 64, view.y1 - view.y0 + 64); }
  // camino de piedra alrededor del edificio y hacia abajo
  g.fillStyle = '#94b0c2'; g.fillRect(b.x - 10, b.y - 10, b.w + 20, b.h + 20);
  g.fillStyle = '#7f8fa8';
  for (let x = b.x - 10; x < b.x + b.w + 10; x += 8) { g.fillRect(x, b.y - 10, 1, 10); g.fillRect(x + 4, b.y + b.h, 1, 10); }
  for (let y = b.y - 10; y < b.y + b.h + 10; y += 8) { g.fillRect(b.x - 10, y, 10, 1); g.fillRect(b.x + b.w, y + 4, 10, 1); }
  const cx = b.x + b.w / 2;
  g.fillStyle = '#94b0c2'; g.fillRect(cx - 10, b.y + b.h + 10, 20, Math.max(0, view.y1 - (b.y + b.h + 10)));
  g.fillStyle = '#7f8fa8'; for (let y = b.y + b.h + 10; y < view.y1; y += 8) g.fillRect(cx - 10, y, 20, 1);
  // sombra del edificio
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(b.x + 5, b.y + 6, b.w, b.h);
  // árboles y farolas alrededor
  let v = 0;
  for (let x = b.x - 40; x < b.x + b.w + 30; x += 44) { tree(g, x, b.y - 46, v++); if (Math.abs(x + 12 - cx) > 24) tree(g, x + 16, b.y + b.h + 16, v++); }
  for (let y = b.y; y < b.y + b.h; y += 48) { tree(g, b.x - 44, y, v++); tree(g, b.x + b.w + 18, y + 20, v++); }
  for (const [lx, ly] of [[b.x - 20, b.y - 24], [b.x + b.w + 12, b.y - 24], [cx - 26, b.y + b.h + 14], [cx + 20, b.y + b.h + 14]] as const) lampPost(g, lx, ly, night);
  // noche: oscurecer el exterior (las salas mantienen su luz)
  if (night > 0) {
    g.fillStyle = `rgba(16,18,44,${0.55 * night})`;
    g.fillRect(view.x0 - 2, view.y0 - 2, view.x1 - view.x0 + 4, view.y1 - view.y0 + 4);
    for (const [lx, ly] of [[b.x - 20, b.y - 24], [b.x + b.w + 12, b.y - 24], [cx - 26, b.y + b.h + 14], [cx + 20, b.y + b.h + 14]] as const) lampPost(g, lx, ly, night);
  }
}
