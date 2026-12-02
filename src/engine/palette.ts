// Paleta base (16 colores) — mantiene la identidad visual en toda la app.
export const P = {
  ink: '#1a1c2c', plum: '#5d275d', red: '#b13e53', orange: '#ef7d57', yellow: '#ffcd75',
  lime: '#a7f070', green: '#38b764', teal: '#257179', navy: '#29366f', blue: '#3b5dc9',
  sky: '#41a6f6', cyan: '#73eff7', white: '#f4f4f4', silver: '#94b0c2', slate: '#566c86', night: '#333c57',
} as const;

export const HAIR = ['#1a1c2c', '#5d275d', '#b13e53', '#ef7d57', '#ffcd75', '#566c86', '#6b3e2a'];
export const SKIN = ['#f6c9a2', '#e0a37a', '#a86b4a', '#6e4430'];
export const SHIRT = ['#3b5dc9', '#b13e53', '#38b764', '#ef7d57', '#5d275d', '#41a6f6', '#257179', '#ffcd75'];
export const PANTS = ['#29366f', '#333c57', '#566c86', '#5d275d'];

export function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * f)));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}
