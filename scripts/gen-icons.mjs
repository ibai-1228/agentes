// Genera los iconos PNG (PWA, iOS, Android, Tauri) a partir de public/favicon.svg
// (pixel art 16×16 con <rect>) sin dependencias: rasterizado + codificador PNG propio.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const svg = readFileSync(new URL('../public/favicon.svg', import.meta.url), 'utf8');
const N = 16;
const grid = Array.from({ length: N * N }, () => null);
for (const m of svg.matchAll(/<rect([^>]*)\/>/g)) {
  const a = Object.fromEntries([...m[1].matchAll(/(\w+)="([^"]*)"/g)].map((x) => [x[1], x[2]]));
  const x = +(a.x ?? 0), y = +(a.y ?? 0), w = +a.width, h = +a.height;
  const c = a.fill.match(/[0-9a-f]{2}/gi).map((v) => parseInt(v, 16));
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) grid[j * N + i] = c;
}

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};

function png(size, padding = 0, bg = [26, 28, 44]) {
  const inner = size - padding * 2;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let c = bg;
      const ix = x - padding, iy = y - padding;
      if (ix >= 0 && iy >= 0 && ix < inner && iy < inner) c = grid[Math.floor((iy / inner) * N) * N + Math.floor((ix / inner) * N)] ?? bg;
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2]; raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const out = new URL('../public/icons/', import.meta.url);
mkdirSync(out, { recursive: true });
const files = {
  'icon-192.png': png(192),
  'icon-512.png': png(512),
  'icon-maskable-512.png': png(512, 64), // zona segura del 80 % para Android
  'apple-touch-icon.png': png(180),
  'icon-1024.png': png(1024), // fuente para `npx tauri icon` y `npx @capacitor/assets`
};
for (const [name, buf] of Object.entries(files)) writeFileSync(new URL(name, out), buf);
console.log('Iconos generados:', Object.keys(files).join(', '));
