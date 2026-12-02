// Compatibilidad con navegadores antiguos (p. ej. iPhone con iOS < 15.4).
const c = globalThis.crypto as Crypto & { randomUUID?: () => string };
if (c && typeof c.randomUUID !== 'function') {
  c.randomUUID = () => {
    const b = c.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` as `${string}-${string}-${string}-${string}-${string}`;
  };
}
if (typeof globalThis.structuredClone !== 'function') {
  (globalThis as { structuredClone: <T>(v: T) => T }).structuredClone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
}
export {};
