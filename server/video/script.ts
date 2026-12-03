/**
 * PIXEL WORKERS · guionista de vídeos.
 * Convierte una idea en un guion de escenas (VideoSpec) usando SOLO las piezas
 * que sabe dibujar el motor (renderer.js), con el estilo de vídeo explicativo:
 * frases cortas, un personaje que reacciona, datos visuales y un gancho fuerte.
 */
import type { VideoElement, VideoScene, VideoSpec } from './make';

export const CATALOG = `PIEZAS DISPONIBLES (campo "type") y sus parámetros:
- boy: el protagonista (chico de pelo de punta y camiseta verde). expression: neutral|happy|surprised|worried|thinking|angry. look: -1..1 (mirada).
- girl: segunda persona (dependienta con moño, camiseta roja). expression igual que boy. badge: texto corto en la camiseta (p. ej. "1€").
- store_front: fachada de tienda con letrero luminoso. text: letrero (máx. 12 caracteres).
- basket: cesta de la compra llena.
- price_tag: etiqueta de precio. text: precio corto ("1€", "0,30€", "-30%", "2x1"). color: yellow|red|green|blue|orange.
- stack: pila de productos. count: 3-18.
- ship: buque portacontenedores navegando (usar con background "sea").
- conveyor: cinta de fábrica con contador. text: p. ej. "×1.000.000" (usar con background "factory").
- bar_chart: gráfica de barras animada. title: texto. bars: [{label, value (número), top (texto opcional sobre la barra), color: red|green|blue|yellow}] (máx. 4).
- cash_register: caja registradora con pantalla. line1, line2: textos cortos. footer: texto opcional.
- coins: lluvia de monedas.
- checklist: lista con casillas que se van marcando. title, items: [{text, checked: true|false}] (máx. 5).
- bag: bolsa de compra. text: rótulo.
- receipt: ticket de compra. text: total (p. ej. "15,00 €").
- question_marks: interrogaciones flotando.
- exclamation: signo de exclamación.
- title: titular grande. text, color: red|white|yellow|navy.
- card: tarjeta con dato. small: texto pequeño arriba, text: dato grande.
- big_number: número que cuenta hacia arriba. value (número), prefix, suffix, color: navy|red.
- emoji: un emoji grande. text: el emoji.
FONDOS ("background"): street (calle de noche), shelves (estanterías claras), shelves_dark (estanterías azules), cream (fondo liso claro), sea (mar y cielo), factory (fábrica), navy (azul liso), red (rojo liso).
POSICIÓN de cada pieza ("at"): center|top|upper|middle|lower|bottom|left|right|top_left|top_right|bottom_left|bottom_right (o x/y en un lienzo de 1080×1920; los subtítulos ocupan la zona y≈1550-1750, no pongas nada importante ahí).
scale: 0.3-2.5. from: momento de la escena en que aparece (0 = al empezar, 0.5 = a mitad). enter: pop|slide_up|slide_left|drop|fade.`;

export function scriptPrompt(idea: string, cfg: { audience?: string; duration?: string; style?: string }) {
  return `Escribe el guion de un vídeo vertical para TikTok, estilo «explicación animada» (como los vídeos de economía cotidiana: un personaje que se pregunta algo, datos visuales sencillos y una conclusión clara).

IDEA: ${idea}
Público: ${cfg.audience || 'general, en España'}
Duración objetivo: ${cfg.duration || '60 segundos'} (cada escena dura lo que tarda en leerse su narración; ~2,5 palabras por segundo).
${cfg.style ? `Estilo: ${cfg.style}` : ''}

REGLAS:
- 8 a 14 escenas. Narración en español de España, natural y hablada, frases cortas (8-22 palabras por escena).
- La primera escena es un GANCHO (pregunta o dato sorprendente). La última, una conclusión o consejo y una llamada a seguir la cuenta.
- Cada escena: 1 a 4 piezas que ILUSTREN exactamente lo que dice la narración. Usa el personaje "boy" en varias escenas con la expresión adecuada.
- Solo datos verdaderos y prudentes; si no estás seguro de una cifra, usa «aproximadamente» o no la des.
- Sin marcas comerciales ni personajes con derechos de autor.

${CATALOG}

Devuelve SOLO un objeto JSON válido (sin texto antes ni después, sin \`\`\`), con esta forma:
{"title": "título del vídeo", "caption": "texto de publicación para TikTok (1-2 frases)", "hashtags": ["#..."], "scenes": [{"narration": "...", "background": "...", "elements": [{"type": "...", ...}]}]}`;
}

const TYPES = new Set(['boy', 'girl', 'store_front', 'basket', 'price_tag', 'stack', 'ship', 'conveyor', 'bar_chart', 'cash_register', 'coins', 'checklist', 'bag', 'receipt', 'question_marks', 'exclamation', 'title', 'card', 'big_number', 'emoji']);
const BGS = new Set(['street', 'shelves', 'shelves_dark', 'cream', 'sea', 'factory', 'navy', 'red']);

/** Extrae y valida el JSON del guion (la IA a veces añade texto o se pasa de largo). */
export function parseSpec(raw: string): VideoSpec {
  const start = raw.indexOf('{'), end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('El guion no contiene JSON');
  const data = JSON.parse(raw.slice(start, end + 1)) as Partial<VideoSpec>;
  const scenes: VideoScene[] = (Array.isArray(data.scenes) ? data.scenes : [])
    .filter((s) => s && typeof s.narration === 'string' && s.narration.trim())
    .slice(0, 16)
    .map((s) => ({
      narration: s.narration.trim().slice(0, 300),
      background: BGS.has(String(s.background)) ? String(s.background) : 'cream',
      elements: (Array.isArray(s.elements) ? s.elements : [])
        .filter((e): e is VideoElement => !!e && typeof e === 'object' && TYPES.has(String((e as VideoElement).type)))
        .slice(0, 5),
    }));
  if (scenes.length < 3) throw new Error('El guion tiene muy pocas escenas');
  return {
    title: String(data.title || 'Vídeo').slice(0, 120),
    caption: String(data.caption || '').slice(0, 300),
    hashtags: (Array.isArray(data.hashtags) ? data.hashtags : []).map(String).slice(0, 8),
    scenes,
  };
}
