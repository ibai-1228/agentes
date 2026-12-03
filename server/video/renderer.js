/* PIXEL WORKERS · motor de vídeo (se ejecuta dentro de Chromium headless).
 * Dibuja cada fotograma 1080×1920 en SVG, estilo ilustración plana:
 *  - biblioteca de piezas (personaje con expresiones, tienda, estanterías,
 *    etiquetas, gráficas, caja registradora, monedas, barco, fábrica, lista…)
 *  - animaciones de entrada sincronizadas con la narración
 *  - subtítulos palabra a palabra.
 * window.setupVideo(spec, timeline) y window.renderAt(segundos).
 */
(() => {
  const W = 1080, H = 1920;
  const C = {
    ink: '#1f2233', cream: '#f2ead7', cream2: '#e6dcc3', navy: '#2b3f7d', navy2: '#22336a', red: '#e04b3a', yellow: '#f2c230',
    green: '#3fa35b', teal: '#2f8f74', sky: '#8fd0ea', blue: '#3c6fc4', orange: '#f08a3c', pink: '#f3a6b8', purple: '#7a5bb5',
    skin: '#ebb68c', skin2: '#d99f73', hair: '#3a2a22', white: '#ffffff', grey: '#9aa3b5',
  };
  const PRODUCT_COLS = [C.red, C.blue, C.yellow, C.green, C.pink, C.orange, C.purple, '#5bc0be', '#f7d6e0', '#9ad1a3'];

  /* ------------------------------------------------------------ utilidades */
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const easeOutBack = (x) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
  const easeOut = (x) => 1 - Math.pow(1 - x, 3);
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const txt = (x, y, s, size, fill, weight = 700, anchor = 'middle', extra = '') =>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" font-family="Fredoka, sans-serif" ${extra}>${esc(s)}</text>`;
  const fitSize = (s, max, width) => Math.min(max, Math.floor(width / Math.max(1, String(s).length * 0.64)));

  /* ----------------------------------------------------------- fondos */
  function background(kind, t) {
    seed = 7;
    switch (kind) {
      case 'street': {
        let s = `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a2c5c"/><stop offset="1" stop-color="#7d5f93"/></linearGradient></defs>`;
        s += `<rect width="${W}" height="${H}" fill="url(#sky)"/><circle cx="830" cy="230" r="70" fill="#f6e7b0"/>`;
        for (let i = 0; i < 9; i++) {
          const bx = i * 130 - 20, bh = 500 + rnd() * 500;
          s += `<rect x="${bx}" y="${H - 420 - bh}" width="125" height="${bh + 420}" fill="${i % 2 ? '#26285a' : '#30336b'}"/>`;
          for (let r = 0; r < 10; r++) for (let c = 0; c < 3; c++) if (rnd() > 0.45) s += `<rect x="${bx + 18 + c * 34}" y="${H - 400 - bh + 30 + r * 70}" width="18" height="26" fill="#f2c96b" opacity="0.85"/>`;
        }
        return s + `<rect y="${H - 380}" width="${W}" height="380" fill="#3b3d63"/>`;
      }
      case 'shelves':
      case 'shelves_dark': {
        const dark = kind === 'shelves_dark';
        let s = `<rect width="${W}" height="${H}" fill="${dark ? C.navy : '#dcd6ca'}"/>`;
        for (let row = 0; row < 7; row++) {
          const y = 140 + row * 250;
          s += `<rect x="0" y="${y + 170}" width="${W}" height="18" fill="${dark ? '#1b2b5c' : '#c9c2b4'}"/>`;
          let x = 20;
          while (x < W - 40) {
            const w = 40 + rnd() * 45, h = 60 + rnd() * 100, col = PRODUCT_COLS[Math.floor(rnd() * PRODUCT_COLS.length)];
            const alpha = dark ? 1 : 0.55;
            if (rnd() > 0.5) s += `<rect x="${x}" y="${y + 170 - h}" width="${w}" height="${h}" rx="8" fill="${col}" opacity="${alpha}"/><rect x="${x + 8}" y="${y + 190 - h}" width="${w - 16}" height="${h * 0.3}" rx="4" fill="#fff" opacity="${alpha * 0.7}"/>`;
            else s += `<circle cx="${x + w / 2}" cy="${y + 170 - w / 2}" r="${w / 2}" fill="${col}" opacity="${alpha}"/>`;
            x += w + 10 + rnd() * 18;
          }
        }
        return s;
      }
      case 'sea': {
        let s = `<defs><linearGradient id="sk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7cc4e4"/><stop offset="1" stop-color="#f6e7c8"/></linearGradient></defs>`;
        s += `<rect width="${W}" height="${H * 0.45}" fill="url(#sk)"/><circle cx="760" cy="360" r="85" fill="#f8e8a4"/>`;
        for (const [cx, cy] of [[200, 260], [620, 200], [900, 520]]) s += `<g transform="translate(${(cx + t * 12) % (W + 200) - 100},${cy})"><ellipse rx="70" ry="26" fill="#fff"/><ellipse cx="-40" cy="8" rx="45" ry="20" fill="#fff"/><ellipse cx="45" cy="8" rx="45" ry="20" fill="#fff"/></g>`;
        s += `<rect y="${H * 0.45}" width="${W}" height="${H * 0.55}" fill="#2c6ea3"/>`;
        for (let i = 0; i < 26; i++) { const x = (i * 197) % W, y = H * 0.48 + (i * 131) % (H * 0.5); s += `<path d="M${x} ${y} q20 -14 40 0 q20 14 40 0" stroke="#3f86bd" stroke-width="6" fill="none"/>`; }
        return s;
      }
      case 'factory': {
        let s = `<rect width="${W}" height="${H}" fill="#2c3a6b"/>`;
        for (let i = 0; i < 6; i++) s += `<path d="M${i * 220 - 60} 0 L${i * 220 + 120} 260" stroke="#1f2a52" stroke-width="24"/>`;
        for (let i = 0; i < 4; i++) s += `<rect x="${40 + i * 260}" y="330" width="220" height="190" rx="8" fill="#6fa6e2" stroke="#1f2a52" stroke-width="10"/><path d="M${150 + i * 260} 330 V520 M${40 + i * 260} 425 H${260 + i * 260}" stroke="#1f2a52" stroke-width="8"/>`;
        return s + `<rect y="${H - 520}" width="${W}" height="520" fill="#232f5a"/>`;
      }
      case 'navy': return `<rect width="${W}" height="${H}" fill="${C.navy}"/>`;
      case 'red': return `<rect width="${W}" height="${H}" fill="${C.red}"/>`;
      case 'cream':
      default:
        return `<defs><radialGradient id="cr"><stop offset="0" stop-color="#f8f2e2"/><stop offset="1" stop-color="${C.cream2}"/></radialGradient></defs><rect width="${W}" height="${H}" fill="url(#cr)"/>`;
    }
  }

  /* ----------------------------------------------------------- personajes */
  function face(expr, t, look = 0) {
    const blink = (t % 3.7) < 0.12;
    const eye = (x) => blink
      ? `<path d="M${x - 40} 0 q40 18 80 0" stroke="${C.ink}" stroke-width="8" fill="none"/>`
      : `<circle cx="${x}" cy="0" r="46" fill="#fff" stroke="${C.ink}" stroke-width="7"/><circle cx="${x + look * 10}" cy="4" r="${expr === 'surprised' ? 14 : 18}" fill="${C.ink}"/>`;
    let s = eye(-62) + eye(62);
    const brow = { worried: [-12, 10], surprised: [-26, -26], happy: [-18, -18], thinking: [-10, -24], angry: [12, -12] }[expr] || [-16, -16];
    s += `<path d="M-100 ${-70 + brow[0]} L-30 ${-78}" stroke="${C.ink}" stroke-width="9" stroke-linecap="round"/><path d="M30 -78 L100 ${-70 + brow[1]}" stroke="${C.ink}" stroke-width="9" stroke-linecap="round"/>`;
    s += `<path d="M0 30 q-8 22 6 26" stroke="${C.skin2}" stroke-width="6" fill="none"/>`;
    const talk = (Math.floor(t * 9) % 3);
    switch (expr) {
      case 'happy': s += `<path d="M-50 85 q50 55 100 0 z" fill="${C.ink}"/><path d="M-30 110 q30 18 60 0" fill="#e57c7c"/>`; break;
      case 'surprised': s += `<ellipse cx="0" cy="98" rx="18" ry="24" fill="${C.ink}"/>`; break;
      case 'worried': s += `<ellipse cx="0" cy="98" rx="14" ry="${12 + talk * 3}" fill="${C.ink}"/><path d="M150 -60 q16 30 0 44 q-16 -14 0 -44" fill="#6cc3ef"/>`; break;
      case 'thinking': s += `<path d="M-30 96 q30 -12 60 4" stroke="${C.ink}" stroke-width="8" fill="none"/>`; break;
      case 'angry': s += `<path d="M-40 106 q40 -30 80 0" stroke="${C.ink}" stroke-width="9" fill="none"/>`; break;
      default: s += talk ? `<ellipse cx="0" cy="98" rx="26" ry="${8 + talk * 6}" fill="${C.ink}"/>` : `<path d="M-30 96 h60" stroke="${C.ink}" stroke-width="8"/>`;
    }
    return s;
  }

  function boy(p, t) {
    const expr = p.expression || 'neutral';
    const bob = Math.sin(t * 2.2) * 6;
    return `<g transform="translate(0 ${bob})">
      <path d="M-300 760 Q-300 300 0 300 Q300 300 300 760 Z" fill="${C.teal}"/><path d="M0 300 Q300 300 300 760 L0 760 Z" fill="#287c65"/>
      <rect x="-55" y="160" width="110" height="160" fill="${C.skin2}"/>
      <circle cx="-180" cy="20" r="42" fill="${C.skin}"/><circle cx="180" cy="20" r="42" fill="${C.skin2}"/>
      <ellipse cx="0" cy="10" rx="180" ry="200" fill="${C.skin}"/><path d="M0 -190 A180 200 0 0 1 0 210 Z" fill="${C.skin2}" opacity="0.45"/>
      <path d="M-185 -40 L-200 -150 L-150 -120 L-140 -230 L-80 -160 L-40 -270 L10 -170 L70 -260 L90 -160 L160 -220 L150 -120 L205 -140 L185 -40 Q120 -150 0 -150 Q-120 -150 -185 -40 Z" fill="${C.hair}"/>
      <g transform="translate(0 10)">${face(expr, t, p.look || 0)}</g>
    </g>`;
  }

  function girl(p, t) {
    const expr = p.expression || 'happy';
    const bob = Math.sin(t * 2 + 1) * 5;
    return `<g transform="translate(0 ${bob})">
      <path d="M-280 760 Q-280 300 0 300 Q280 300 280 760 Z" fill="${C.red}"/><path d="M-120 300 h240 v120 h-240 z" fill="#fff" opacity="0.9"/>
      ${p.badge ? `<rect x="-70" y="430" width="140" height="90" rx="12" fill="#c0392b"/>${txt(0, 495, p.badge, 54, C.yellow)}` : ''}
      <rect x="-50" y="160" width="100" height="160" fill="${C.skin2}"/>
      <circle cx="0" cy="-230" r="70" fill="#a0612f"/>
      <ellipse cx="0" cy="10" rx="170" ry="190" fill="${C.skin}"/>
      <path d="M-175 20 Q-190 -190 0 -190 Q190 -190 175 20 Q150 -110 0 -120 Q-150 -110 -175 20 Z" fill="#a0612f"/>
      <circle cx="-110" cy="70" r="26" fill="#f2a0a0" opacity="0.6"/><circle cx="110" cy="70" r="26" fill="#f2a0a0" opacity="0.6"/>
      <g transform="translate(0 10) scale(0.92)">${face(expr, t, p.look || 0)}</g>
    </g>`;
  }

  /* ----------------------------------------------------------- piezas */
  const PIECES = {
    boy: (p, t) => boy(p, t),
    girl: (p, t) => girl(p, t),
    store_front: (p, t) => {
      const on = Math.floor(t * 3) % 2;
      let s = `<rect x="-380" y="-420" width="760" height="840" fill="#f4efe2" stroke="${C.ink}" stroke-width="10"/>
        <rect x="-400" y="-560" width="800" height="170" rx="20" fill="${C.red}" stroke="${C.ink}" stroke-width="10"/>`;
      for (let i = 0; i < 18; i++) s += `<circle cx="${-370 + i * 43.5}" cy="-575" r="9" fill="${(i + on) % 2 ? C.yellow : '#fff3c4'}"/>`;
      s += txt(0, -440, p.text || 'TIENDA', fitSize(p.text || 'TIENDA', 110, 700), C.yellow, 800, 'middle', `stroke="${C.ink}" stroke-width="6" paint-order="stroke"`);
      s += `<rect x="-330" y="-330" width="380" height="560" fill="#fff" stroke="${C.ink}" stroke-width="8"/><rect x="110" y="-330" width="220" height="750" fill="#f7e7b7" stroke="${C.ink}" stroke-width="8"/>`;
      seed = 3;
      for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) s += `<rect x="${-310 + c * 60}" y="${-300 + r * 130}" width="44" height="${50 + (c % 3) * 12}" rx="6" fill="${PRODUCT_COLS[(r * 6 + c) % PRODUCT_COLS.length]}"/>`;
      return s;
    },
    basket: (p, t) => {
      let s = `<path d="M-230 -60 Q0 -330 230 -60" stroke="${C.ink}" stroke-width="22" fill="none"/>`;
      seed = 11;
      for (let i = 0; i < 7; i++) s += `<rect x="${-200 + i * 58}" y="${-130 - rnd() * 60}" width="50" height="${90 + rnd() * 50}" rx="8" fill="${PRODUCT_COLS[i % PRODUCT_COLS.length]}" stroke="${C.ink}" stroke-width="4"/>`;
      s += `<path d="M-260 -60 H260 L220 220 H-220 Z" fill="${C.red}" stroke="${C.ink}" stroke-width="10"/>`;
      for (let i = 1; i < 6; i++) s += `<path d="M${-260 + i * 87} -60 L${-220 + i * 73} 220" stroke="#b33326" stroke-width="8"/>`;
      return s;
    },
    price_tag: (p, t) => {
      const col = { red: C.red, green: C.green, blue: C.blue, orange: C.orange }[p.color] || C.yellow;
      const label = p.text || '1€';
      const w = Math.max(260, 70 * String(label).length + 120);
      return `<path d="M${-w / 2} -95 H${w / 2 - 60} L${w / 2 + 10} 0 L${w / 2 - 60} 95 H${-w / 2} Z" fill="${col}" stroke="${C.ink}" stroke-width="10" stroke-linejoin="round"/>
        <circle cx="${w / 2 - 40}" cy="0" r="16" fill="#fff" stroke="${C.ink}" stroke-width="6"/>${txt(-30, 38, label, 110, C.ink, 800)}`;
    },
    stack: (p, t) => {
      const n = clamp(p.count || 10, 3, 18);
      let s = '';
      for (let i = 0; i < n; i++) s += `<rect x="-200" y="${-i * 28}" width="400" height="26" rx="6" fill="${PRODUCT_COLS[i % PRODUCT_COLS.length]}" stroke="${C.ink}" stroke-width="4"/>`;
      return s;
    },
    ship: (p, t) => {
      const dx = (t * 30) % 60 - 30, rock = Math.sin(t * 1.6) * 1.5;
      let s = `<g transform="translate(${dx} 0) rotate(${rock})">`;
      for (let r = 0; r < 3; r++) for (let c = 0; c < 9; c++) s += `<rect x="${-400 + c * 72}" y="${-190 + r * 52}" width="68" height="48" fill="${PRODUCT_COLS[(r * 9 + c) % 6]}" stroke="${C.ink}" stroke-width="4"/>`;
      s += `<rect x="260" y="-300" width="110" height="260" fill="#fff" stroke="${C.ink}" stroke-width="6"/><rect x="300" y="-360" width="30" height="70" fill="${C.red}"/>`;
      for (let i = 0; i < 3; i++) s += `<rect x="${275 + i * 32}" y="-270" width="22" height="22" fill="${C.sky}"/>`;
      s += `<path d="M-460 -36 H440 L400 90 H-420 Z" fill="${C.ink}"/><rect x="-440" y="10" width="860" height="14" fill="${C.red}"/></g>`;
      return s;
    },
    conveyor: (p, t) => {
      let s = `<rect x="-160" y="-420" width="320" height="200" rx="14" fill="${C.orange}" stroke="${C.ink}" stroke-width="10"/><rect x="-130" y="-370" width="260" height="90" rx="8" fill="#fff"/>${txt(0, -305, p.text || '×1.000.000', fitSize(p.text || '×1.000.000', 64, 240), C.ink, 800)}
        <rect x="-10" y="-220" width="20" height="120" fill="${C.ink}"/><circle cx="-120" cy="-400" r="12" fill="${C.green}"/><circle cx="120" cy="-400" r="12" fill="${C.red}"/>`;
      const off = (t * 120) % 140;
      for (let i = -4; i < 5; i++) s += `<rect x="${i * 140 + off - 50}" y="-110" width="90" height="110" rx="8" fill="${i % 2 ? C.red : '#e8e2d2'}" stroke="${C.ink}" stroke-width="5"/>`;
      s += `<rect x="-560" y="0" width="1120" height="44" rx="22" fill="#4a556f"/>`;
      for (let i = 0; i < 14; i++) s += `<circle cx="${-520 + i * 80}" cy="22" r="14" fill="#2b3350"/>`;
      return s;
    },
    bar_chart: (p, t, k) => {
      const bars = (p.bars || []).slice(0, 4);
      const max = Math.max(1, ...bars.map((b) => Number(b.value) || 0));
      let s = p.title ? txt(0, -780, p.title, fitSize(p.title, 110, 900), C.red, 800) : '';
      s += `<path d="M-420 0 H420" stroke="${C.ink}" stroke-width="8"/>`;
      const bw = 240, gap = (840 - bars.length * bw) / (bars.length + 1);
      bars.forEach((b, i) => {
        const h = 620 * ((Number(b.value) || 0) / max) * easeOut(clamp(k * 1.4 - i * 0.25, 0, 1));
        const x = -420 + gap + i * (bw + gap);
        const col = { red: C.red, green: C.green, blue: C.blue, yellow: C.yellow }[b.color] || [C.blue, C.red, C.green, C.yellow][i % 4];
        s += `<rect x="${x}" y="${-h}" width="${bw}" height="${h}" fill="${col}" stroke="${C.ink}" stroke-width="6"/>`;
        if (h > 40) s += txt(x + bw / 2, -h - 24, b.top ?? `${b.value}`, 60, C.ink, 800);
        s += txt(x + bw / 2, 60, b.label || '', 44, '#6b6f80', 600);
      });
      return s;
    },
    cash_register: (p, t) => `
      <rect x="-330" y="-80" width="660" height="360" rx="24" fill="#2b3350" stroke="${C.ink}" stroke-width="10"/>
      <rect x="-280" y="-40" width="560" height="160" rx="10" fill="#1f5d3a"/>
      ${txt(0, 30, p.line1 || '', fitSize(p.line1 || '', 60, 520), '#7cf2a0', 700)}${txt(0, 95, p.line2 || '', fitSize(p.line2 || '', 60, 520), '#7cf2a0', 700)}
      ${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<rect x="${-260 + (i % 4) * 135}" y="${150 + Math.floor(i / 4) * 55}" width="110" height="40" rx="8" fill="${i % 3 ? '#fff' : C.yellow}"/>`).join('')}
      <rect x="-380" y="280" width="760" height="90" rx="14" fill="#a8774a" stroke="${C.ink}" stroke-width="8"/>${p.footer ? txt(0, 345, p.footer, 52, '#fff', 700) : ''}`,
    coins: (p, t) => {
      let s = '';
      for (let i = 0; i < 16; i++) {
        const x = -450 + ((i * 137) % 900), y = ((t * 380 + i * 230) % 1500) - 700;
        s += `<g transform="translate(${x} ${y}) scale(${0.7 + (i % 3) * 0.2} 1)"><circle r="38" fill="${C.yellow}" stroke="#b8860b" stroke-width="8"/>${txt(0, 16, '€', 40, '#b8860b', 800)}</g>`;
      }
      return s;
    },
    checklist: (p, t, k) => {
      const items = (p.items || []).slice(0, 5);
      let s = `<rect x="-360" y="-420" width="720" height="${200 + items.length * 190}" rx="20" fill="#f4efe2" stroke="${C.ink}" stroke-width="10"/>
        <rect x="-360" y="-420" width="720" height="110" rx="20" fill="${C.red}"/>${txt(0, -345, p.title || 'LISTA', 56, '#fff', 800)}`;
      items.forEach((it, i) => {
        const y = -260 + i * 190;
        const checked = it.checked !== false && k > (i + 1) / (items.length + 1);
        s += `<rect x="-310" y="${y}" width="620" height="150" rx="14" fill="#e8e0cb" stroke="${C.ink}" stroke-width="6"/>
          <rect x="-280" y="${y + 40}" width="70" height="70" rx="10" fill="#fff" stroke="${C.ink}" stroke-width="6"/>
          ${checked ? `<path d="M-268 ${y + 76} l22 24 l40 -52" stroke="${C.green}" stroke-width="14" fill="none" stroke-linecap="round"/>` : ''}
          ${txt(-180, y + 92, it.text || '', fitSize(it.text || '', 50, 460), C.ink, 600, 'start')}`;
      });
      return s;
    },
    bag: (p, t) => `<path d="M-180 -200 H180 L210 260 H-210 Z" fill="#b07a45" stroke="${C.ink}" stroke-width="10"/>
      <path d="M-90 -200 q90 -110 180 0" stroke="${C.ink}" stroke-width="12" fill="none"/>
      ${[0, 1, 2].map((i) => `<rect x="${-120 + i * 80}" y="-260" width="70" height="${110 - i * 15}" rx="8" fill="${PRODUCT_COLS[i + 2]}" stroke="${C.ink}" stroke-width="5"/>`).join('')}
      ${txt(0, 100, p.text || '', fitSize(p.text || '', 64, 340), C.red, 800)}`,
    receipt: (p, t) => `<path d="M-160 -360 H160 V320 l-40 30 l-40 -30 l-40 30 l-40 -30 l-40 30 l-40 -30 l-40 30 l-40 -30 Z" fill="#fff" stroke="${C.ink}" stroke-width="8"/>
      ${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="-120" y="${-300 + i * 60}" width="${200 - (i % 3) * 40}" height="14" rx="7" fill="#c9c9c9"/>`).join('')}
      ${txt(0, 260, p.text || '', fitSize(p.text || '', 72, 300), C.red, 800)}`,
    question_marks: (p, t) => [[-260, -120, 0], [240, -220, 1], [60, -330, 2]].map(([x, y, i]) =>
      `<g transform="translate(${x} ${y + Math.sin(t * 3 + i) * 16}) rotate(${(i - 1) * 12})">${txt(0, 0, '?', 220, C.yellow, 800, 'middle', `stroke="${C.ink}" stroke-width="10" paint-order="stroke"`)}</g>`).join(''),
    exclamation: (p, t) => `<g transform="rotate(${Math.sin(t * 8) * 6})">${txt(0, 0, '!', 260, C.red, 800, 'middle', `stroke="${C.ink}" stroke-width="10" paint-order="stroke"`)}</g>`,
    title: (p, t) => {
      const col = { red: C.red, white: '#fff', yellow: C.yellow, navy: C.navy }[p.color] || C.red;
      return txt(0, 0, p.text || '', fitSize(p.text || '', 120, 960), col, 800, 'middle', col === '#fff' || col === C.yellow ? `stroke="${C.ink}" stroke-width="10" paint-order="stroke"` : '');
    },
    card: (p, t) => {
      const lines = [p.small, p.text].filter(Boolean);
      return `<rect x="-320" y="-130" width="640" height="260" rx="28" fill="#fff" stroke="${C.ink}" stroke-width="8"/>
        ${p.small ? txt(0, -40, p.small, 46, '#6b6f80', 600) : ''}${txt(0, p.small ? 70 : 35, p.text || '', fitSize(p.text || '', 100, 560), C.green, 800)}`;
    },
    big_number: (p, t, k) => {
      const target = Number(p.value) || 0, cur = Math.round(target * easeOut(clamp(k * 1.6, 0, 1)));
      const shown = `${p.prefix || ''}${cur.toLocaleString('es-ES')}${p.suffix || ''}`;
      return txt(0, 0, shown, fitSize(shown, 220, 980), p.color === 'red' ? C.red : C.navy, 800);
    },
    emoji: (p, t) => `<text x="0" y="0" font-size="${p.size || 260}" text-anchor="middle" dominant-baseline="middle">${esc(p.text || '⭐')}</text>`,
  };

  /* --------------------------------------------- posiciones y animaciones */
  const SLOTS = {
    center: [540, 900], top: [540, 420], upper: [540, 620], middle: [540, 960], lower: [540, 1250], bottom: [540, 1500],
    left: [300, 960], right: [780, 960], top_left: [300, 450], top_right: [780, 450], bottom_left: [300, 1450], bottom_right: [780, 1450],
  };
  const DEFAULT_SLOT = {
    boy: [540, 1180], girl: [740, 1100], store_front: [540, 980], basket: [540, 1150], ship: [540, 1000], conveyor: [540, 1150],
    bar_chart: [540, 1350], cash_register: [540, 1200], checklist: [540, 980], coins: [540, 900], bag: [540, 1450], receipt: [800, 1500],
    question_marks: [540, 420], title: [540, 360], card: [540, 1560], stack: [540, 1350], price_tag: [540, 600], big_number: [540, 900],
    exclamation: [840, 380], emoji: [540, 800],
  };

  function placed(e, t, k) {
    const make = PIECES[e.type];
    if (!make) return '';
    const [sx, sy] = (e.x != null && e.y != null) ? [e.x, e.y] : (SLOTS[e.at] || DEFAULT_SLOT[e.type] || SLOTS.center);
    const scale = clamp(Number(e.scale) || 1, 0.3, 2.5);
    const start = clamp(Number(e.from) || 0, 0, 0.95); // fracción de la escena en la que aparece
    const local = (k - start) / 0.12;
    if (local < 0) return '';
    const p = clamp(local, 0, 1);
    let tf = '', op = 1;
    switch (e.enter || 'pop') {
      case 'slide_up': tf = `translate(0 ${(1 - easeOut(p)) * 500})`; break;
      case 'slide_left': tf = `translate(${(1 - easeOut(p)) * 900} 0)`; break;
      case 'drop': tf = `translate(0 ${-(1 - easeOut(p)) * 700})`; break;
      case 'fade': op = p; break;
      case 'none': break;
      default: tf = `scale(${Math.max(0.01, easeOutBack(p))})`;
    }
    const kk = clamp((k - start) / Math.max(0.05, 1 - start), 0, 1);
    return `<g transform="translate(${sx} ${sy}) scale(${scale})" opacity="${op}"><g transform="${tf}">${make(e, t, kk)}</g></g>`;
  }

  /* ----------------------------------------------------------- subtítulos */
  function caption(word, t0, t) {
    if (!word) return '';
    const p = clamp((t - t0) / 0.12, 0, 1);
    const s = 0.85 + 0.15 * easeOutBack(p);
    const size = fitSize(word, 118, 900);
    return `<g transform="translate(540 1660) scale(${s})">${txt(0, 0, word, size, '#fff', 800, 'middle', `stroke="${C.ink}" stroke-width="16" paint-order="stroke" stroke-linejoin="round"`)}</g>`;
  }

  /* ----------------------------------------------------------- API */
  let SPEC = null, TL = null;
  window.setupVideo = (spec, timeline) => { SPEC = spec; TL = timeline; };
  window.renderAt = (t) => {
    const scenes = TL.scenes;
    let i = scenes.findIndex((s) => t < s.end);
    if (i < 0) i = scenes.length - 1;
    const sc = SPEC.scenes[i], tl = scenes[i];
    const k = clamp((t - tl.start) / Math.max(0.01, tl.end - tl.start), 0, 1);
    const zoom = 1 + 0.04 * k; // ligero acercamiento continuo
    let svg = `<g transform="translate(540 960) scale(${zoom}) translate(-540 -960)">${background(sc.background, t)}`;
    for (const e of (sc.elements || []).slice(0, 8)) svg += placed(e, t, k);
    svg += `</g>`;
    const w = tl.words.find((x) => t >= x.start && t < x.end);
    svg += caption(w && w.text, w ? w.start : t, t);
    // fundido muy corto entre escenas
    const edge = Math.min(t - tl.start, tl.end - t);
    if (edge < 0.08) svg += `<rect width="${W}" height="${H}" fill="#000" opacity="${(0.08 - edge) * 4}"/>`;
    document.getElementById('v').innerHTML = svg;
  };
})();
